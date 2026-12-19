// app/dashboard/settings/actions.ts
'use server';

import { revalidatePath } from 'next/cache';
import { getSavedEsp32LinkAction } from '../actions';
import { getSupabaseAdmin, requireAuthenticatedUser } from '../rbac';
import {
  PARAMETER_THRESHOLDS,
  ParameterKey,
  SettingColumnKey,
  StatusLevel,
} from '../thresholds';

const SETTING_TO_PARAMETER: Record<SettingColumnKey, ParameterKey> = {
  notTemp: 'Temperature',
  notSoil: 'Soil Moisture',
  notRain: 'Sunlight',
  notTank: 'Water Reservoir',
};

const ALLOWED_READ_STYLES = new Set(['Statistical', 'Descriptive']);

function buildAlertDescription(params: {
  parameter: ParameterKey;
  status: StatusLevel;
  formattedValue: string;
  safeRangeText: string;
  readStyle?: string | null;
}) {
  const { parameter, status, formattedValue, safeRangeText, readStyle } = params;
  const isDescriptive = (readStyle || '').toLowerCase() === 'descriptive';

  return isDescriptive
    ? `[${parameter}] Alert: ${parameter} reached ${formattedValue} (${status}), outside the safe range of ${safeRangeText}.`
    : `[${parameter}] Alert: ${formattedValue} (${status} · Safe: ${safeRangeText})`;
}

export async function fetchUserSettingsAction() {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return { success: false, unauthorized: true, error: 'Not authenticated' };
    }

    const supabase = getSupabaseAdmin();

    const { data: userAcc, error: userError } = await supabase
      .from('UserAcc')
      .select('SettingID')
      .eq('AccID', auth.user.AccID)
      .maybeSingle();

    if (userError || !userAcc || !userAcc.SettingID) {
      return {
        success: true,
        settings: {
          readStyle: 'Statistical',
          notTemp: true,
          notSoil: true,
          notRain: true,
          notTank: true,
        },
      };
    }

    const { data: settings, error: settingsError } = await supabase
      .from('UserSettings')
      .select('*')
      .eq('SettingID', userAcc.SettingID)
      .maybeSingle();

    if (settingsError || !settings) {
      return {
        success: true,
        settings: {
          readStyle: 'Statistical',
          notTemp: true,
          notSoil: true,
          notRain: true,
          notTank: true,
        },
      };
    }

    return { success: true, settings };
  } catch (err: any) {
    console.error('Error fetching user settings:', err?.code || err?.message || 'Unknown error');
    return { success: false };
  }
}

export async function updateUserSettingsAction(fields: {
  readStyle?: string;
  notTemp?: boolean;
  notSoil?: boolean;
  notRain?: boolean;
  notTank?: boolean;
}) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return { success: false, unauthorized: true, error: 'Not authenticated' };
    }

    if (!fields || typeof fields !== 'object') {
      return { success: false, error: 'Invalid settings payload.' };
    }

    const sanitizedFields: {
      readStyle?: 'Statistical' | 'Descriptive';
      notTemp?: boolean;
      notSoil?: boolean;
      notRain?: boolean;
      notTank?: boolean;
    } = {};

    if (fields.readStyle !== undefined) {
      if (typeof fields.readStyle !== 'string' || !ALLOWED_READ_STYLES.has(fields.readStyle)) {
        return { success: false, error: 'Invalid reading style.' };
      }
      sanitizedFields.readStyle = fields.readStyle as 'Statistical' | 'Descriptive';
    }

    for (const key of ['notTemp', 'notSoil', 'notRain', 'notTank'] as const) {
      if (fields[key] !== undefined) {
        if (typeof fields[key] !== 'boolean') {
          return { success: false, error: `Invalid value for ${key}.` };
        }
        sanitizedFields[key] = fields[key];
      }
    }

    if (Object.keys(sanitizedFields).length === 0) {
      return { success: true };
    }

    const supabase = getSupabaseAdmin();

    // 1. Get UserAcc and existing SettingID
    const { data: userAcc, error: userError } = await supabase
      .from('UserAcc')
      .select('AccID, SettingID')
      .eq('AccID', auth.user.AccID)
      .maybeSingle();

    if (userError || !userAcc) return { success: false, error: 'User not found' };

    let settingId = userAcc.SettingID;
    let previousSettings: {
      readStyle: string;
      notTemp: boolean;
      notSoil: boolean;
      notRain: boolean;
      notTank: boolean;
    } = {
      readStyle: 'Statistical',
      notTemp: false,
      notSoil: false,
      notRain: false,
      notTank: false,
    };

    if (!settingId) {
      // Create new UserSettings row if none linked yet
      const defaultSettings = {
        readStyle: 'Statistical',
        notTemp: true,
        notSoil: true,
        notRain: true,
        notTank: true,
        ...sanitizedFields,
      };

      const { data: newSetting, error: insertError } = await supabase
        .from('UserSettings')
        .insert([defaultSettings])
        .select('SettingID, readStyle, notTemp, notSoil, notRain, notTank')
        .single();

      if (insertError || !newSetting) {
        return { success: false, error: 'Failed to create settings' };
      }

      settingId = newSetting.SettingID;

      // Link SettingID back to UserAcc
      await supabase
        .from('UserAcc')
        .update({ SettingID: settingId })
        .eq('AccID', userAcc.AccID);
    } else {
      // Read existing settings before updating to detect false -> true transitions
      const { data: existingRow } = await supabase
        .from('UserSettings')
        .select('readStyle, notTemp, notSoil, notRain, notTank')
        .eq('SettingID', settingId)
        .maybeSingle();

      if (existingRow) {
        previousSettings = {
          readStyle: existingRow.readStyle || 'Statistical',
          notTemp: Boolean(existingRow.notTemp),
          notSoil: Boolean(existingRow.notSoil),
          notRain: Boolean(existingRow.notRain),
          notTank: Boolean(existingRow.notTank),
        };
      }

      // Update existing UserSettings row
      const { error: updateError } = await supabase
        .from('UserSettings')
        .update(sanitizedFields)
        .eq('SettingID', settingId);

      if (updateError) return { success: false, error: 'Failed to update settings.' };
    }

    // 2. Detect any notification switches turned from false -> true
    const toggleColumns: SettingColumnKey[] = ['notTemp', 'notSoil', 'notRain', 'notTank'];
    const reEnabledColumns = toggleColumns.filter(
      (col) => sanitizedFields[col] === true && previousSettings[col] === false
    );

    // 3. Immediately evaluate the latest EnvParam reading for re-enabled parameters
    if (reEnabledColumns.length > 0) {
      const savedRes = await getSavedEsp32LinkAction();
      const activeDeviceId = savedRes?.success ? savedRes.savedDevice?.deviceId ?? null : null;

      if (activeDeviceId && activeDeviceId !== 'ESP32-WIFIMANAGER-AP') {
        const { data: latestEnv } = await supabase
          .from('EnvParam')
          .select('temperature, soil, sunlight, water_lvl')
          .eq('device_id', activeDeviceId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (latestEnv) {
          const effectiveReadStyle = sanitizedFields.readStyle || previousSettings.readStyle;
          const nowIso = new Date().toISOString();
          const notificationsToInsert: {
            AccID: number;
            desc: string;
            isRead: boolean;
            created_at: string;
          }[] = [];

          for (const col of reEnabledColumns) {
            const paramKey = SETTING_TO_PARAMETER[col];
            const config = PARAMETER_THRESHOLDS[paramKey];
            const rawValue = (latestEnv as Record<string, any>)[config.envField];

            if (rawValue === null || rawValue === undefined || !Number.isFinite(Number(rawValue))) {
              continue;
            }

            const numericVal = Number(rawValue);
            const currentStatus = config.evaluateStatus(numericVal);

            // Emit 1 alert immediately if the threshold is currently breached
            if (currentStatus !== 'Safe') {
              notificationsToInsert.push({
                AccID: userAcc.AccID,
                desc: buildAlertDescription({
                  parameter: paramKey,
                  status: currentStatus,
                  formattedValue: config.formatValue(numericVal),
                  safeRangeText: config.safeRangeText,
                  readStyle: effectiveReadStyle,
                }),
                isRead: false,
                created_at: nowIso,
              });
            }
          }

          if (notificationsToInsert.length > 0) {
            const { error: notifError } = await supabase
              .from('Notification')
              .insert(notificationsToInsert);

            if (notifError) {
              console.error(
                'Error inserting resumed threshold notifications:',
                notifError?.code || notifError?.message || 'Unknown error'
              );
            }
          }
        }
      }
    }

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/settings');
    return { success: true };
  } catch (err: any) {
    console.error('Error updating user settings:', err?.code || err?.message || 'Unknown error');
    return { success: false, error: 'Failed to update settings.' };
  }
}