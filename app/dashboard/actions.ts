'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import {
  PARAMETER_THRESHOLDS,
  ParameterKey,
  SettingColumnKey,
  StatusLevel,
  TelemetrySnapshot,
} from './thresholds';

const SESSION_IDLE_TIMEOUT_SECONDS = 30 * 60;
const SESSION_IDLE_TIMEOUT_MS = SESSION_IDLE_TIMEOUT_SECONDS * 1000;

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';
  return createClient(supabaseUrl, supabaseKey);
};

// Serializes threshold evaluation per AccID to prevent duplicate inserts from concurrent polls
const activeEvaluationLocks = new Map<number, Promise<any>>();

export interface Esp32DeviceItem {
  deviceId: string;
  name: string;
  apSsid: string;
  portalIp: string;
  wifiSsid?: string | null;
  status: 'Captive Portal Active' | 'Online' | 'Offline';
  lastSeen?: string | null;
  source: 'wifimanager-portal' | 'realtime-presence';
}

export interface ExportEnvRow {
  created_at: string;
  temperature: number;
  soil: number;
  sunlight: number;
  water_lvl: number;
  battery: number;
  voltage: number;
}

function parseConnectedDeviceCookie(rawValue?: string): Esp32DeviceItem | null {
  if (!rawValue) return null;
  try {
    const parsed = JSON.parse(rawValue);
    if (parsed && typeof parsed.deviceId === 'string' && parsed.deviceId.trim()) {
      return parsed as Esp32DeviceItem;
    }
    return null;
  } catch {
    return null;
  }
}

function hasValidSession(cookieStore: Awaited<ReturnType<typeof cookies>>): boolean {
  const loggedInUsername = cookieStore.get('sproutly_session')?.value;
  const lastActiveCookie = cookieStore.get('sproutly_last_active')?.value;
  if (!loggedInUsername) return false;

  const lastActiveMs = Number(lastActiveCookie);
  if (!Number.isFinite(lastActiveMs) || Date.now() - lastActiveMs > SESSION_IDLE_TIMEOUT_MS) {
    return false;
  }

  return true;
}

function buildNotificationDesc(params: {
  parameter: ParameterKey;
  isAlert: boolean;
  status: StatusLevel;
  formattedValue: string;
  safeRangeText: string;
  readStyle?: string | null;
}) {
  const { parameter, isAlert, status, formattedValue, safeRangeText, readStyle } = params;
  const isDescriptive = (readStyle || '').toLowerCase() === 'descriptive';

  if (isAlert) {
    return isDescriptive
      ? `[${parameter}] Alert: ${parameter} reached ${formattedValue} (${status}), outside the safe range of ${safeRangeText}.`
      : `[${parameter}] Alert: ${formattedValue} (${status} · Safe: ${safeRangeText})`;
  }

  return isDescriptive
    ? `[${parameter}] Normal: ${parameter} returned to normal at ${formattedValue} (Safe range: ${safeRangeText}).`
    : `[${parameter}] Normal: ${formattedValue} (Back within ${safeRangeText})`;
}

/**
 * Saves the accumulated sunlight exposure seconds into `EnvParam.sunlight`
 * once an active exposure session transitions back to shaded (`Exposed -> Shaded`).
 */
export async function saveSunlightExposureAction(params: {
  accumulatedSeconds: number;
  temperature?: number;
  soil?: number;
  water_lvl?: number;
}) {
  try {
    const cookieStore = await cookies();
    if (!hasValidSession(cookieStore)) {
      return { success: false, error: 'Session expired. Please log in again.' };
    }

    const savedDevice = parseConnectedDeviceCookie(
      cookieStore.get('sproutly_connected_device')?.value
    );
    const activeDeviceId = savedDevice?.deviceId || null;
    if (!activeDeviceId || activeDeviceId === 'ESP32-WIFIMANAGER-AP') {
      return { success: false, error: 'No connected ESP32 device.' };
    }

    const cleanSeconds = Math.max(1, Math.round(Number(params.accumulatedSeconds) || 0));
    if (!Number.isFinite(cleanSeconds) || cleanSeconds <= 0) {
      return { success: false, error: 'Invalid accumulated sunlight duration.' };
    }

    const supabase = getSupabase();

    // Deduplicate if the ESP32 firmware already inserted this completed exposure row
    const fiveSecondsAgoIso = new Date(Date.now() - 5000).toISOString();
    const { data: recentExposure } = await supabase
      .from('EnvParam')
      .select('created_at, sunlight')
      .eq('device_id', activeDeviceId)
      .gt('sunlight', 0)
      .gte('created_at', fiveSecondsAgoIso)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (recentExposure) {
      return { success: true, deduplicated: true, savedSeconds: recentExposure.sunlight };
    }

    // Inherit latest sensor metrics if any snapshot field was omitted
    let temperature = Number(params.temperature);
    let soil = Number(params.soil);
    let waterLvl = Number(params.water_lvl);

    if (
      !Number.isFinite(temperature) ||
      !Number.isFinite(soil) ||
      !Number.isFinite(waterLvl)
    ) {
      const { data: latestRow } = await supabase
        .from('EnvParam')
        .select('temperature, soil, water_lvl')
        .eq('device_id', activeDeviceId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!Number.isFinite(temperature)) temperature = Number(latestRow?.temperature ?? 0);
      if (!Number.isFinite(soil)) soil = Number(latestRow?.soil ?? 0);
      if (!Number.isFinite(waterLvl)) waterLvl = Number(latestRow?.water_lvl ?? 0);
    }

    const nowIso = new Date().toISOString();
    const { error: insertError } = await supabase.from('EnvParam').insert([
      {
        device_id: activeDeviceId,
        temperature,
        soil,
        sunlight: cleanSeconds,
        water_lvl: waterLvl,
        created_at: nowIso,
      },
    ]);

    if (insertError) {
      console.error('Error saving accumulated sunlight to EnvParam:', insertError);
      return { success: false, error: insertError.message };
    }

    return { success: true, savedSeconds: cleanSeconds };
  } catch (err: any) {
    console.error('Unexpected error saving sunlight exposure:', err);
    return { success: false, error: err?.message || 'Failed to save sunlight exposure.' };
  }
}

/**
 * Evaluates a sensor reading against thresholds using `UserAcc`, `UserSettings`, and `Notification`:
 * - Creates 1 alert notification when a threshold is met (only if that parameter toggle is true in `UserSettings`)
 * - Suppresses duplicate notifications while the parameter remains out of range
 * - Creates 1 normal notification when the parameter returns to the safe range
 */
export async function evaluateThresholdNotifications(params: {
  reading: TelemetrySnapshot;
  targetAccId?: number;
  forceAlertIfBreached?: boolean;
}) {
  const runEvaluation = async () => {
    try {
      const { reading, targetAccId, forceAlertIfBreached = false } = params;
      const supabase = getSupabase();

      let accQuery = supabase.from('UserAcc').select('AccID, SettingID');
      if (targetAccId !== undefined) {
        accQuery = accQuery.eq('AccID', targetAccId);
      }

      const { data: accounts, error: accError } = await accQuery;
      if (accError || !accounts || accounts.length === 0) {
        return { success: true, created: 0 };
      }

      const settingIds = Array.from(
        new Set(
          accounts
            .map((acc: any) => acc.SettingID)
            .filter((id: any) => id !== null && id !== undefined)
        )
      );

      const settingsMap = new Map<number, any>();
      if (settingIds.length > 0) {
        const { data: settingsRows } = await supabase
          .from('UserSettings')
          .select('SettingID, readStyle, notTemp, notSoil, notRain, notTank')
          .in('SettingID', settingIds);

        (settingsRows || []).forEach((row: any) => {
          settingsMap.set(Number(row.SettingID), row);
        });
      }

      const parameterKeys = Object.keys(PARAMETER_THRESHOLDS) as ParameterKey[];
      const rowsToInsert: {
        AccID: number;
        desc: string;
        isRead: boolean;
        created_at: string;
      }[] = [];

      const nowIso = new Date().toISOString();

      for (const acc of accounts as any[]) {
        // Default to enabled when UserAcc.SettingID is null (matches fetchUserSettingsAction)
        const settings =
          acc.SettingID !== null && acc.SettingID !== undefined
            ? settingsMap.get(Number(acc.SettingID))
            : {
                readStyle: 'Statistical',
                notTemp: true,
                notSoil: true,
                notRain: true,
                notTank: true,
              };

        if (!settings) continue;

        for (const paramKey of parameterKeys) {
          const config = PARAMETER_THRESHOLDS[paramKey];

          // Only generate notifications if the setting in UserSettings is true
          const isEnabled = Boolean(settings[config.settingColumn]);
          if (!isEnabled) continue;

          const rawValue = reading[config.envField];
          if (rawValue === null || rawValue === undefined || !Number.isFinite(Number(rawValue))) {
            continue;
          }

          const numericVal = Number(rawValue);
          const currentStatus = config.evaluateStatus(numericVal);
          const isThresholdMet = currentStatus !== 'Safe';

          // Order by NotifID descending so the latest state transition is always deterministic
          const prefix = `[${paramKey}]`;
          const { data: lastNotif } = await supabase
            .from('Notification')
            .select('NotifID, desc')
            .eq('AccID', acc.AccID)
            .ilike('desc', `${prefix}%`)
            .order('NotifID', { ascending: false })
            .limit(1)
            .maybeSingle();

          const wasAlertActive = Boolean(lastNotif?.desc?.startsWith(`${prefix} Alert:`));

          if ((!wasAlertActive || forceAlertIfBreached) && isThresholdMet) {
            rowsToInsert.push({
              AccID: acc.AccID,
              desc: buildNotificationDesc({
                parameter: paramKey,
                isAlert: true,
                status: currentStatus,
                formattedValue: config.formatValue(numericVal),
                safeRangeText: config.safeRangeText,
                readStyle: settings.readStyle,
              }),
              isRead: false,
              created_at: nowIso,
            });
          } else if (wasAlertActive && !isThresholdMet) {
            rowsToInsert.push({
              AccID: acc.AccID,
              desc: buildNotificationDesc({
                parameter: paramKey,
                isAlert: false,
                status: 'Safe',
                formattedValue: config.formatValue(numericVal),
                safeRangeText: config.safeRangeText,
                readStyle: settings.readStyle,
              }),
              isRead: false,
              created_at: nowIso,
            });
          }
        }
      }

      if (rowsToInsert.length > 0) {
        const { error: insertError } = await supabase.from('Notification').insert(rowsToInsert);
        if (insertError) {
          console.error('Error inserting into Notification:', insertError);
          return { success: false, error: insertError.message };
        }
      }

      return { success: true, created: rowsToInsert.length };
    } catch (err: any) {
      console.error('Error evaluating threshold notifications:', err);
      return { success: false, error: err?.message || 'Failed to evaluate notifications.' };
    }
  };

  if (params.targetAccId !== undefined) {
    const previous = activeEvaluationLocks.get(params.targetAccId) || Promise.resolve();
    const current = previous.then(runEvaluation, runEvaluation);
    activeEvaluationLocks.set(params.targetAccId, current);
    try {
      return await current;
    } finally {
      if (activeEvaluationLocks.get(params.targetAccId) === current) {
        activeEvaluationLocks.delete(params.targetAccId);
      }
    }
  }

  return runEvaluation();
}

/**
 * Updates `notTemp`, `notSoil`, `notRain`, or `notTank` in `UserSettings`.
 * When switched from false -> true, immediately evaluates the latest `EnvParam`
 * reading so notifications resume right away if a threshold is currently met.
 */
export async function updateParameterNotificationSettingAction(
  column: SettingColumnKey,
  enabled: boolean
) {
  try {
    const cookieStore = await cookies();
    if (!hasValidSession(cookieStore)) {
      return { success: false, error: 'Session expired. Please log in again.' };
    }

    const sessionUsername = cookieStore.get('sproutly_session')?.value?.trim();
    if (!sessionUsername) return { success: false, error: 'Not authenticated' };

    const supabase = getSupabase();
    const { data: userRow, error: userErr } = await supabase
      .from('UserAcc')
      .select('AccID, SettingID')
      .ilike('username', sessionUsername)
      .maybeSingle();

    if (userErr || !userRow?.SettingID) {
      return { success: false, error: 'UserSettings record not found for account.' };
    }

    const { error: updateErr } = await supabase
      .from('UserSettings')
      .update({ [column]: enabled })
      .eq('SettingID', userRow.SettingID);

    if (updateErr) {
      return { success: false, error: updateErr.message };
    }

    // Resume threshold evaluation immediately when switched back ON (false -> true)
    if (enabled) {
      const savedDevice = parseConnectedDeviceCookie(
        cookieStore.get('sproutly_connected_device')?.value
      );
      const activeDeviceId = savedDevice?.deviceId || null;

      if (activeDeviceId && activeDeviceId !== 'ESP32-WIFIMANAGER-AP') {
        const { data: latestEnv } = await supabase
          .from('EnvParam')
          .select('temperature, soil, sunlight, water_lvl')
          .eq('device_id', activeDeviceId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (latestEnv) {
          await evaluateThresholdNotifications({
            reading: latestEnv,
            targetAccId: userRow.AccID,
            forceAlertIfBreached: true,
          });
        }
      }
    }

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/settings');
    return { success: true };
  } catch (err: any) {
    console.error('Error updating UserSettings notification toggle:', err);
    return { success: false, error: err?.message || 'Failed to update setting.' };
  }
}

export async function fetchDashboardDataAction(
  metricFilter: string,
  selectedDate?: string,
  fromIso?: string,
  toIso?: string
) {
  try {
    const cookieStore = await cookies();
    const loggedInUsername = cookieStore.get('sproutly_session')?.value;

    if (!hasValidSession(cookieStore)) {
      return {
        success: true,
        hasConnectedDevice: false,
        username: 'User',
        activeDeviceId: null,
        activeDeviceName: null,
        latestStats: {
          temperature: 0,
          soil: 0,
          sunlight: 0,
          water_lvl: 0,
          battery: 0,
          voltage: 0,
          created_at: null,
          sunlight_duration: null,
          plant: 'Unassigned',
        },
        chartHistory: [],
      };
    }

    const savedDevice = parseConnectedDeviceCookie(
      cookieStore.get('sproutly_connected_device')?.value
    );
    const activeDeviceId = savedDevice?.deviceId || null;
    const supabase = getSupabase();

    let resolvedUsername = 'User';

    if (loggedInUsername) {
      const { data, error } = await supabase
        .from('UserAcc')
        .select('AccID, username')
        .ilike('username', loggedInUsername)
        .maybeSingle();

      if (!error && data) {
        resolvedUsername = data.username;
      } else {
        resolvedUsername = loggedInUsername;
      }
    }

    if (!activeDeviceId) {
      return {
        success: true,
        hasConnectedDevice: false,
        username: resolvedUsername,
        activeDeviceId: null,
        activeDeviceName: null,
        latestStats: {
          temperature: 0,
          soil: 0,
          sunlight: 0,
          water_lvl: 0,
          battery: 0,
          voltage: 0,
          created_at: null,
          sunlight_duration: null,
          plant: 'Unassigned',
        },
        chartHistory: [],
      };
    }

    // 1. Fetch the latest overall EnvParam reading scoped to the connected device (for the 4 cards)
    const { data: latestRow, error: latestError } = await supabase
      .from('EnvParam')
      .select('*')
      .eq('device_id', activeDeviceId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    let latestStats = {
      temperature: 0,
      soil: 0,
      sunlight: 0,
      water_lvl: 0,
      battery: 0,
      voltage: 0,
      created_at: null as string | null,
      sunlight_duration: null as number | null,
    };

    if (!latestError && latestRow) {
      const savedSunlightSeconds = Number(latestRow.sunlight ?? 0);
      latestStats = {
        temperature: latestRow.temperature ?? 0,
        soil: latestRow.soil ?? 0,
        // Saved EnvParam.sunlight holds accumulated seconds recorded when returning to shaded
        sunlight: 0,
        water_lvl: latestRow.water_lvl ?? 0,
        battery: latestRow.battery ?? 0,
        voltage: latestRow.voltage ?? 0,
        created_at: latestRow.created_at ?? null,
        sunlight_duration: savedSunlightSeconds > 0 ? savedSunlightSeconds : null,
      };
    }

    // 2. Fetch plant name scoped to the connected device
    let plantName = 'Letsugas';
    const { data: devicePlant } = await supabase
      .from('Plant')
      .select('name')
      .eq('device_id', activeDeviceId)
      .order('plantID', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (devicePlant?.name) {
      plantName = devicePlant.name;
    } else {
      const { data: fallbackPlant } = await supabase
        .from('Plant')
        .select('name')
        .is('device_id', null)
        .order('plantID', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (fallbackPlant?.name) plantName = fallbackPlant.name;
    }

    // 3. Resolve target day boundaries (prefers exact browser-computed local UTC ISO bounds)
    let rangeStartIso: string;
    let rangeEndIso: string;

    const parsedFrom = fromIso ? new Date(fromIso) : null;
    const parsedTo = toIso ? new Date(toIso) : null;

    if (
      parsedFrom &&
      parsedTo &&
      !Number.isNaN(parsedFrom.getTime()) &&
      !Number.isNaN(parsedTo.getTime()) &&
      parsedFrom <= parsedTo
    ) {
      rangeStartIso = parsedFrom.toISOString();
      rangeEndIso = parsedTo.toISOString();
    } else if (selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
      rangeStartIso = new Date(`${selectedDate}T00:00:00.000`).toISOString();
      rangeEndIso = new Date(`${selectedDate}T23:59:59.999`).toISOString();
    } else {
      const now = new Date();
      rangeStartIso = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        0,
        0,
        0,
        0
      ).toISOString();
      rangeEndIso = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        23,
        59,
        59,
        999
      ).toISOString();
    }

    // 4. Fetch ONLY readings within the selected day for the connected device
    let chartHistory: any[] = [];

    const dataKeyMap: Record<string, string> = {
      Temperature: 'temperature',
      'Soil Moisture': 'soil',
      Sunlight: 'sunlight',
      'Water Tank': 'water_lvl',
      Battery: 'battery',
    };

    const targetDataKey = dataKeyMap[metricFilter] || 'temperature';

    const { data: historyData, error: historyError } = await supabase
      .from('EnvParam')
      .select('*')
      .eq('device_id', activeDeviceId)
      .gte('created_at', rangeStartIso)
      .lte('created_at', rangeEndIso)
      .order('created_at', { ascending: true })
      .limit(1000);

    if (!historyError && historyData) {
      const minuteBuckets = new Set<string>();
      let hasSubMinuteReadings = false;
      for (const item of historyData) {
        const d = new Date(item.created_at);
        if (!isNaN(d.getTime())) {
          const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}`;
          if (minuteBuckets.has(key)) {
            hasSubMinuteReadings = true;
            break;
          }
          minuteBuckets.add(key);
        }
      }

      chartHistory = historyData.map((item) => {
        const dateObj = new Date(item.created_at);
        const dateLabel = isNaN(dateObj.getTime())
          ? ''
          : dateObj.toLocaleDateString([], {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });
        const timeLabel = isNaN(dateObj.getTime())
          ? ''
          : dateObj.toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              ...(hasSubMinuteReadings ? { second: '2-digit' } : {}),
            });

        const accumulatedSunSec = Number(item.sunlight ?? 0);
        return {
          created_at: item.created_at ?? null,
          date: dateLabel,
          time: timeLabel,
          value: item[targetDataKey] ?? 0,
          voltage: item.voltage ?? 0,
          sunlight: accumulatedSunSec,
          sunlight_duration: accumulatedSunSec > 0 ? accumulatedSunSec : null,
          status: accumulatedSunSec > 0 ? 'Exposed' : 'Shaded',
        };
      });
    }

    return {
      success: true,
      hasConnectedDevice: true,
      username: resolvedUsername,
      activeDeviceId,
      activeDeviceName: savedDevice?.name || activeDeviceId,
      latestStats: { ...latestStats, plant: plantName },
      chartHistory,
    };
  } catch (err) {
    console.error('Error in dashboard server action:', err);
    return {
      success: false,
      hasConnectedDevice: false,
      username: 'User',
      activeDeviceId: null,
      activeDeviceName: null,
      latestStats: {
        temperature: 0,
        soil: 0,
        sunlight: 0,
        water_lvl: 0,
        battery: 0,
        voltage: 0,
        created_at: null,
        sunlight_duration: null,
        plant: 'Unassigned',
      },
      chartHistory: [],
    };
  }
}

export async function fetchExportEnvDataAction(params: {
  rangeType: 'today' | 'week' | 'month' | 'custom';
  startDate?: string;
  endDate?: string;
}) {
  try {
    const cookieStore = await cookies();
    if (!hasValidSession(cookieStore)) {
      return {
        success: false,
        error: 'There is currently no device connected. Please connect your device first.',
        rows: [] as ExportEnvRow[],
      };
    }

    const savedDevice = parseConnectedDeviceCookie(
      cookieStore.get('sproutly_connected_device')?.value
    );
    const activeDeviceId = savedDevice?.deviceId || null;

    if (!activeDeviceId) {
      return {
        success: false,
        error: 'There is currently no device connected. Please connect your device first.',
        rows: [] as ExportEnvRow[],
      };
    }

    const supabase = getSupabase();
    const now = new Date();
    let fromIso: string;
    let toIso: string = now.toISOString();

    if (params.rangeType === 'today') {
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      fromIso = startOfDay.toISOString();
    } else if (params.rangeType === 'week') {
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      fromIso = weekAgo.toISOString();
    } else if (params.rangeType === 'month') {
      const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      fromIso = monthAgo.toISOString();
    } else {
      if (!params.startDate || !params.endDate) {
        return {
          success: false,
          error: 'Please select both a start date and an end date.',
          rows: [] as ExportEnvRow[],
        };
      }
      const start = new Date(`${params.startDate}T00:00:00`);
      const end = new Date(`${params.endDate}T23:59:59.999`);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
        return {
          success: false,
          error: 'Invalid date range. Ensure Start Date is on or before End Date.',
          rows: [] as ExportEnvRow[],
        };
      }
      fromIso = start.toISOString();
      toIso = end.toISOString();
    }

    const { data, error } = await supabase
      .from('EnvParam')
      .select('created_at, temperature, soil, sunlight, water_lvl')
      .eq('device_id', activeDeviceId)
      .gte('created_at', fromIso)
      .lte('created_at', toIso)
      .order('created_at', { ascending: true })
      .limit(1000);

    if (error) {
      return { success: false, error: error.message, rows: [] as ExportEnvRow[] };
    }

    const rows: ExportEnvRow[] = (data || []).map((r: any) => ({
      created_at: r.created_at,
      temperature: Number(r.temperature ?? 0),
      soil: Number(r.soil ?? 0),
      sunlight: Number(r.sunlight ?? 0),
      water_lvl: Number(r.water_lvl ?? 0),
      battery: 0,
      voltage: 0,
    }));

    return {
      success: true,
      deviceId: activeDeviceId,
      deviceName: savedDevice?.name || activeDeviceId,
      fromIso,
      toIso,
      rows,
    };
  } catch (err) {
    console.error('Error fetching export EnvParam rows:', err);
    return {
      success: false,
      error: 'Failed to load EnvParam records for export.',
      rows: [] as ExportEnvRow[],
    };
  }
}

export async function updatePlantNameAction(newPlant: string) {
  try {
    const cookieStore = await cookies();
    if (!hasValidSession(cookieStore)) {
      cookieStore.delete('sproutly_connected_device');
      return { success: false, error: 'Session expired. Please log in again.' };
    }

    const savedDevice = parseConnectedDeviceCookie(
      cookieStore.get('sproutly_connected_device')?.value
    );
    const activeDeviceId = savedDevice?.deviceId || null;
    const supabase = getSupabase();

    if (activeDeviceId) {
      const { data: existingDevicePlant } = await supabase
        .from('Plant')
        .select('plantID')
        .eq('device_id', activeDeviceId)
        .limit(1)
        .maybeSingle();

      if (existingDevicePlant) {
        const { error } = await supabase
          .from('Plant')
          .update({ name: newPlant })
          .eq('plantID', existingDevicePlant.plantID);

        if (error) return { success: false, error: error.message };
      } else {
        const { error } = await supabase
          .from('Plant')
          .insert([{ name: newPlant, device_id: activeDeviceId }]);

        if (error) return { success: false, error: error.message };
      }

      return { success: true };
    }

    const { data: existingPlant } = await supabase
      .from('Plant')
      .select('plantID')
      .order('plantID', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingPlant) {
      const { error } = await supabase
        .from('Plant')
        .update({ name: newPlant })
        .eq('plantID', existingPlant.plantID);

      if (error) {
        console.error('Error updating plant table:', error);
        return { success: false, error: error.message };
      }
    } else {
      const { error } = await supabase.from('Plant').insert([{ name: newPlant }]);

      if (error) {
        console.error('Error inserting plant table:', error);
        return { success: false, error: error.message };
      }
    }

    return { success: true };
  } catch (err) {
    console.error('Unexpected error updating plant name:', err);
    return { success: false, error: 'Unexpected error occurred' };
  }
}

export async function refreshSessionActivityAction() {
  try {
    const cookieStore = await cookies();
    const loggedInUsername = cookieStore.get('sproutly_session')?.value;
    const lastActiveCookie = cookieStore.get('sproutly_last_active')?.value;

    if (!loggedInUsername) {
      cookieStore.delete('sproutly_connected_device');
      return { success: false, unauthenticated: true };
    }

    const lastActiveMs = Number(lastActiveCookie);
    if (!Number.isFinite(lastActiveMs) || Date.now() - lastActiveMs > SESSION_IDLE_TIMEOUT_MS) {
      cookieStore.delete('sproutly_session');
      cookieStore.delete('sproutly_last_active');
      cookieStore.delete('sproutly_connected_device');
      const supabase = getSupabase();
      await supabase
        .from('UserAcc')
        .update({ last_seen: null })
        .ilike('username', loggedInUsername);
      return { success: false, expired: true };
    }

    cookieStore.set({
      name: 'sproutly_session',
      value: loggedInUsername,
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: SESSION_IDLE_TIMEOUT_SECONDS,
    });
    cookieStore.set({
      name: 'sproutly_last_active',
      value: String(Date.now()),
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: SESSION_IDLE_TIMEOUT_SECONDS,
    });

    const existingDeviceCookie = cookieStore.get('sproutly_connected_device')?.value;
    if (existingDeviceCookie) {
      cookieStore.set({
        name: 'sproutly_connected_device',
        value: existingDeviceCookie,
        httpOnly: false,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: SESSION_IDLE_TIMEOUT_SECONDS,
      });
    }

    return { success: true };
  } catch (err) {
    console.error('Session activity refresh error:', err);
    return { success: false };
  }
}

export async function fetchLayoutUserDataAction() {
  try {
    const cookieStore = await cookies();
    const loggedInUsername = cookieStore.get('sproutly_session')?.value;
    const lastActiveCookie = cookieStore.get('sproutly_last_active')?.value;
    const supabase = getSupabase();

    if (!loggedInUsername) {
      cookieStore.delete('sproutly_connected_device');
      return { success: false, unauthenticated: true };
    }

    const lastActiveMs = Number(lastActiveCookie);
    if (!Number.isFinite(lastActiveMs) || Date.now() - lastActiveMs > SESSION_IDLE_TIMEOUT_MS) {
      cookieStore.delete('sproutly_session');
      cookieStore.delete('sproutly_last_active');
      cookieStore.delete('sproutly_connected_device');
      await supabase
        .from('UserAcc')
        .update({ last_seen: null })
        .ilike('username', loggedInUsername);
      return { success: false, expired: true };
    }

    const { data, error } = await supabase
      .from('UserAcc')
      .select('AccID, username, role, profile, status')
      .ilike('username', loggedInUsername)
      .maybeSingle();

    if (error) {
      return { success: false };
    }

    const statusLower = (data?.status || 'Active').toLowerCase();
    if (!data || ['deactivated', 'inactive'].includes(statusLower)) {
      cookieStore.delete('sproutly_session');
      cookieStore.delete('sproutly_last_active');
      cookieStore.delete('sproutly_connected_device');
      return { success: false, deactivated: true };
    }

    await supabase
      .from('UserAcc')
      .update({ last_seen: new Date().toISOString() })
      .eq('AccID', data.AccID);

    // Evaluate threshold Alert / Normal transitions across ALL dashboard routes
    let notificationsCreated = 0;
    const savedDevice = parseConnectedDeviceCookie(
      cookieStore.get('sproutly_connected_device')?.value
    );
    const activeDeviceId = savedDevice?.deviceId || null;

    if (activeDeviceId && activeDeviceId !== 'ESP32-WIFIMANAGER-AP') {
      const { data: latestEnv } = await supabase
        .from('EnvParam')
        .select('temperature, soil, sunlight, water_lvl')
        .eq('device_id', activeDeviceId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latestEnv) {
        const evalRes = await evaluateThresholdNotifications({
          reading: latestEnv,
          targetAccId: data.AccID,
        });
        notificationsCreated = evalRes?.created ?? 0;
      }
    }

    return { success: true, userData: data, notificationsCreated };
  } catch (err) {
    console.error('Layout data fetch error:', err);
    return { success: false };
  }
}

export async function fetchRegisteredEsp32DevicesAction(): Promise<Esp32DeviceItem[]> {
  try {
    const cookieStore = await cookies();
    if (!hasValidSession(cookieStore)) {
      return [];
    }

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('Devices')
      .select('device_id, name')
      .order('device_id', { ascending: true });

    if (error || !data) {
      return [];
    }

    return data.map((row: any) => ({
      deviceId: String(row.device_id),
      name: String(row.name || row.device_id),
      apSsid: 'Sproutly-Setup',
      portalIp: '192.168.4.1',
      wifiSsid: null,
      status: 'Offline' as const,
      lastSeen: null,
      source: 'realtime-presence' as const,
    }));
  } catch (err) {
    console.error('Error fetching registered ESP32 devices:', err);
    return [];
  }
}

export async function getSavedEsp32LinkAction() {
  try {
    const cookieStore = await cookies();
    if (!hasValidSession(cookieStore)) {
      return { success: true, savedDevice: null };
    }

    const parsed = parseConnectedDeviceCookie(
      cookieStore.get('sproutly_connected_device')?.value
    );
    if (!parsed) {
      return { success: true, savedDevice: null };
    }

    const supabase = getSupabase();
    const { data: dbDevice } = await supabase
      .from('Devices')
      .select('device_id, name')
      .eq('device_id', parsed.deviceId)
      .maybeSingle();

    if (dbDevice) {
      return {
        success: true,
        savedDevice: {
          ...parsed,
          name: dbDevice.name || parsed.name,
        },
      };
    }

    return { success: true, savedDevice: parsed };
  } catch (err) {
    console.error('Error reading saved ESP32 link:', err);
    return { success: false, savedDevice: null };
  }
}

export async function connectEsp32DeviceAction(payload: {
  deviceId: string;
  name: string;
  apSsid: string;
  portalIp: string;
  wifiSsid?: string;
  source?: 'wifimanager-portal' | 'realtime-presence';
}) {
  try {
    const cookieStore = await cookies();
    if (!hasValidSession(cookieStore)) {
      cookieStore.delete('sproutly_connected_device');
      return { success: false, error: 'Session expired. Please log in again.' };
    }

    const supabase = getSupabase();
    const source = payload.source || 'realtime-presence';

    const connectedRecord: Esp32DeviceItem = {
      deviceId: payload.deviceId.trim(),
      name: payload.name.trim() || payload.deviceId.trim(),
      apSsid: payload.apSsid.trim() || 'Sproutly-Setup',
      portalIp: payload.portalIp.trim() || '192.168.4.1',
      wifiSsid: payload.wifiSsid?.trim() || null,
      status: source === 'wifimanager-portal' ? 'Captive Portal Active' : 'Online',
      lastSeen: new Date().toISOString(),
      source,
    };

    const { error: upsertError } = await supabase.from('Devices').upsert(
      {
        device_id: connectedRecord.deviceId,
        name: connectedRecord.name,
      },
      { onConflict: 'device_id' }
    );

    if (upsertError) {
      console.error('Devices upsert error:', upsertError);
      return { success: false, error: `Database error: ${upsertError.message}` };
    }

    cookieStore.set({
      name: 'sproutly_connected_device',
      value: JSON.stringify(connectedRecord),
      httpOnly: false,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: SESSION_IDLE_TIMEOUT_SECONDS,
    });

    return { success: true, connectedDevice: connectedRecord };
  } catch (err) {
    console.error('Error connecting ESP32 device:', err);
    return { success: false, error: 'Failed to link ESP32 device.' };
  }
}

export async function disconnectEsp32DeviceAction() {
  try {
    const cookieStore = await cookies();
    cookieStore.delete('sproutly_connected_device');
    cookieStore.set({
      name: 'sproutly_connected_device',
      value: '',
      httpOnly: false,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 0,
    });
    return { success: true };
  } catch (err) {
    console.error('Error disconnecting ESP32 device:', err);
    return { success: false };
  }
}