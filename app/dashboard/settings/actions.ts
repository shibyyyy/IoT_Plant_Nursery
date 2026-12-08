// app/dashboard/settings/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { getSavedEsp32LinkAction } from '../actions';
import {
  PARAMETER_THRESHOLDS,
  ParameterKey,
  SettingColumnKey,
  StatusLevel,
} from '../thresholds';

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    '';
  return createClient(supabaseUrl, supabaseKey);
};

const SETTING_TO_PARAMETER: Record<SettingColumnKey, ParameterKey> = {
  notTemp: 'Temperature',
  notSoil: 'Soil Moisture',
  notRain: 'Sunlight',
  notTank: 'Water Reservoir',
};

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
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value?.trim();
    if (!sessionUsername) return { success: false };

    const supabase = getSupabase();

    const { data: userAcc, error: userError } = await supabase
      .from('UserAcc')
      .select('SettingID')
      .ilike('username', sessionUsername)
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
  } catch (err) {
    console.error('Error fetching user settings:', err);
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
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value?.trim();
    if (!sessionUsername) return { success: false, error: 'Not authenticated' };

    const supabase = getSupabase();

    // 1. Get UserAcc and existing SettingID
    const { data: userAcc, error: userError } = await supabase
      .from('UserAcc')
      .select('AccID, SettingID')
      .ilike('username', sessionUsername)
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
        ...fields,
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
        .update(fields)
        .eq('SettingID', settingId);

      if (updateError) return { success: false, error: updateError.message };
    }

    // 2. Detect any notification switches turned from false -> true
    const toggleColumns: SettingColumnKey[] = ['notTemp', 'notSoil', 'notRain', 'notTank'];
    const reEnabledColumns = toggleColumns.filter(
      (col) => fields[col] === true && previousSettings[col] === false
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
          const effectiveReadStyle = fields.readStyle || previousSettings.readStyle;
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
              console.error('Error inserting resumed threshold notifications:', notifError);
            }
          }
        }
      }
    }

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/settings');
    return { success: true };
  } catch (err: any) {
    console.error('Error updating user settings:', err);
    return { success: false, error: err.message };
  }
}