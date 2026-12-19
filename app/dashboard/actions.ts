// app/dashboard/actions.ts
'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import {
  PARAMETER_THRESHOLDS,
  ParameterKey,
  SettingColumnKey,
  StatusLevel,
  TelemetrySnapshot,
} from './thresholds';
import {
  getSupabaseAdmin,
  isAdminRole,
  isDeactivatedStatus,
  requireAuthenticatedUser,
} from './rbac';
import {
  DEVICE_COOKIE_NAME,
  DEVICE_ID_REGEX,
  LEGACY_LAST_ACTIVE_COOKIE,
  SESSION_COOKIE_NAME,
  SESSION_IDLE_TIMEOUT_SECONDS,
  createDeviceToken,
  createSessionToken,
  decodeVerifiedSessionIgnoringExpiry,
  getCookieOptions,
  isSessionExpired,
  sanitizeImageUrl,
  verifyDeviceToken,
  type Esp32DeviceCookieData,
} from './session';

// Serializes threshold evaluation per AccID to prevent duplicate inserts from concurrent polls
const activeEvaluationLocks = new Map<number, Promise<any>>();

const ALLOWED_SETTING_COLUMNS = new Set<SettingColumnKey>([
  'notTemp',
  'notSoil',
  'notRain',
  'notTank',
]);

const ALLOWED_EXPORT_RANGES = new Set(['today', 'week', 'month', 'custom']);
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DASHBOARD_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_EXPORT_WINDOW_MS = 366 * 24 * 60 * 60 * 1000;

export type Esp32DeviceItem = Esp32DeviceCookieData;

export interface ExportEnvRow {
  created_at: string;
  temperature: number;
  soil: number;
  sunlight: number;
  water_lvl: number;
  battery: number;
  voltage: number;
}

type CookieStore = Awaited<ReturnType<typeof cookies>>;

function isValidIpv4(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const num = Number(part);
    return num >= 0 && num <= 255;
  });
}

function getVerifiedDevice(
  cookieStore: CookieStore,
  accId: number
): Esp32DeviceItem | null {
  return verifyDeviceToken(cookieStore.get(DEVICE_COOKIE_NAME)?.value, accId);
}

function clearAuthCookies(cookieStore: CookieStore) {
  const expiredOpts = getCookieOptions(0);
  cookieStore.set({ name: SESSION_COOKIE_NAME, value: '', ...expiredOpts });
  cookieStore.set({ name: DEVICE_COOKIE_NAME, value: '', ...expiredOpts });
  cookieStore.set({ name: LEGACY_LAST_ACTIVE_COOKIE, value: '', ...expiredOpts });
}

function clearDeviceCookie(cookieStore: CookieStore) {
  cookieStore.set({ name: DEVICE_COOKIE_NAME, value: '', ...getCookieOptions(0) });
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

function parseBoundedOptionalNumber(
  value: unknown,
  min: number,
  max: number
): { provided: boolean; valid: boolean; num: number } {
  if (value === undefined || value === null) {
    return { provided: false, valid: true, num: NaN };
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    return { provided: true, valid: false, num: NaN };
  }
  return { provided: true, valid: true, num };
}

/**
 * Private server helper (intentionally NOT exported from this 'use server' module).
 */
async function evaluateThresholdNotifications(params: {
  reading: TelemetrySnapshot;
  targetAccId: number;
  forceAlertIfBreached?: boolean;
}) {
  const runEvaluation = async () => {
    try {
      const { reading, targetAccId, forceAlertIfBreached = false } = params;
      if (!Number.isSafeInteger(targetAccId) || targetAccId <= 0) {
        return { success: false, created: 0, error: 'Invalid account identifier.' };
      }

      const supabase = getSupabaseAdmin();

      const { data: acc, error: accError } = await supabase
        .from('UserAcc')
        .select('AccID, SettingID, status')
        .eq('AccID', targetAccId)
        .maybeSingle();

      if (accError || !acc || isDeactivatedStatus(acc.status)) {
        return { success: true, created: 0 };
      }

      const settings =
        acc.SettingID !== null && acc.SettingID !== undefined
          ? (
              await supabase
                .from('UserSettings')
                .select('SettingID, readStyle, notTemp, notSoil, notRain, notTank')
                .eq('SettingID', acc.SettingID)
                .maybeSingle()
            ).data
          : {
              readStyle: 'Statistical',
              notTemp: true,
              notSoil: true,
              notRain: true,
              notTank: true,
            };

      if (!settings) {
        return { success: true, created: 0 };
      }

      const parameterKeys = Object.keys(PARAMETER_THRESHOLDS) as ParameterKey[];
      const rowsToInsert: {
        AccID: number;
        desc: string;
        isRead: boolean;
        created_at: string;
      }[] = [];

      const nowIso = new Date().toISOString();

      for (const paramKey of parameterKeys) {
        const config = PARAMETER_THRESHOLDS[paramKey];
        const isEnabled = Boolean(settings[config.settingColumn]);
        if (!isEnabled) continue;

        const rawValue = reading[config.envField];
        if (rawValue === null || rawValue === undefined || !Number.isFinite(Number(rawValue))) {
          continue;
        }

        const numericVal = Number(rawValue);
        const currentStatus = config.evaluateStatus(numericVal);
        const isThresholdMet = currentStatus !== 'Safe';

        const prefix = `[${paramKey}]`;
        const { data: lastNotif } = await supabase
          .from('Notification')
          .select('NotifID, desc')
          .eq('AccID', acc.AccID)
          .like('desc', `${prefix}%`)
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

      if (rowsToInsert.length > 0) {
        const { error: insertError } = await supabase.from('Notification').insert(rowsToInsert);
        if (insertError) {
          console.error('Error inserting into Notification:', insertError);
          return { success: false, created: 0, error: 'Failed to save notifications.' };
        }
      }

      return { success: true, created: rowsToInsert.length };
    } catch (err) {
      console.error('Error evaluating threshold notifications:', err);
      return { success: false, created: 0, error: 'Failed to evaluate notifications.' };
    }
  };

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

export async function saveSunlightExposureAction(params: {
  accumulatedSeconds: number;
  temperature?: number;
  soil?: number;
  water_lvl?: number;
}) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return { success: false, error: auth.error };
    }

    const cookieStore = await cookies();
    const savedDevice = getVerifiedDevice(cookieStore, auth.user.AccID);
    const activeDeviceId = savedDevice?.deviceId || null;
    if (!activeDeviceId || activeDeviceId === 'ESP32-WIFIMANAGER-AP') {
      return { success: false, error: 'No connected ESP32 device.' };
    }

    const rawSeconds = Number(params?.accumulatedSeconds);
    if (!Number.isFinite(rawSeconds) || rawSeconds < 1 || rawSeconds > 86400) {
      return { success: false, error: 'Invalid accumulated sunlight duration.' };
    }
    const cleanSeconds = Math.round(rawSeconds);

    const tempCheck = parseBoundedOptionalNumber(params.temperature, -20, 80);
    const soilCheck = parseBoundedOptionalNumber(params.soil, 0, 100);
    const waterCheck = parseBoundedOptionalNumber(params.water_lvl, 0, 100);
    if (!tempCheck.valid || !soilCheck.valid || !waterCheck.valid) {
      return { success: false, error: 'Sensor reading values are out of valid bounds.' };
    }

    const supabase = getSupabaseAdmin();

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

    let temperature = tempCheck.num;
    let soil = soilCheck.num;
    let waterLvl = waterCheck.num;

    if (!tempCheck.provided || !soilCheck.provided || !waterCheck.provided) {
      const { data: latestRow } = await supabase
        .from('EnvParam')
        .select('temperature, soil, water_lvl')
        .eq('device_id', activeDeviceId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!tempCheck.provided) temperature = Number(latestRow?.temperature ?? 0);
      if (!soilCheck.provided) soil = Number(latestRow?.soil ?? 0);
      if (!waterCheck.provided) waterLvl = Number(latestRow?.water_lvl ?? 0);
    }

    const { error: insertError } = await supabase.from('EnvParam').insert([
      {
        device_id: activeDeviceId,
        temperature,
        soil,
        sunlight: cleanSeconds,
        water_lvl: waterLvl,
        created_at: new Date().toISOString(),
      },
    ]);

    if (insertError) {
      console.error('Error saving accumulated sunlight to EnvParam:', insertError);
      return { success: false, error: 'Failed to save sunlight exposure.' };
    }

    return { success: true, savedSeconds: cleanSeconds };
  } catch (err) {
    console.error('Unexpected error saving sunlight exposure:', err);
    return { success: false, error: 'Failed to save sunlight exposure.' };
  }
}

export async function updateParameterNotificationSettingAction(
  column: SettingColumnKey,
  enabled: boolean
) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return { success: false, error: auth.error };
    }

    if (!ALLOWED_SETTING_COLUMNS.has(column) || typeof enabled !== 'boolean') {
      return { success: false, error: 'Invalid notification setting payload.' };
    }

    if (!auth.user.SettingID) {
      return { success: false, error: 'UserSettings record not found for account.' };
    }

    let updatePayload: Partial<Record<SettingColumnKey, boolean>>;
    switch (column) {
      case 'notTemp':
        updatePayload = { notTemp: enabled };
        break;
      case 'notSoil':
        updatePayload = { notSoil: enabled };
        break;
      case 'notRain':
        updatePayload = { notRain: enabled };
        break;
      case 'notTank':
        updatePayload = { notTank: enabled };
        break;
      default:
        return { success: false, error: 'Invalid notification setting column.' };
    }

    const supabase = getSupabaseAdmin();
    const { error: updateErr } = await supabase
      .from('UserSettings')
      .update(updatePayload)
      .eq('SettingID', auth.user.SettingID);

    if (updateErr) {
      console.error('Error updating UserSettings toggle:', updateErr);
      return { success: false, error: 'Failed to update notification setting.' };
    }

    if (enabled) {
      const cookieStore = await cookies();
      const savedDevice = getVerifiedDevice(cookieStore, auth.user.AccID);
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
            targetAccId: auth.user.AccID,
            forceAlertIfBreached: true,
          });
        }
      }
    }

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/settings');
    return { success: true };
  } catch (err) {
    console.error('Error updating UserSettings notification toggle:', err);
    return { success: false, error: 'Failed to update setting.' };
  }
}

export async function markNotificationReadAction(notifId: number) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return { success: false, error: auth.error };
    }

    if (!Number.isSafeInteger(notifId) || notifId <= 0) {
      return { success: false, error: 'Invalid notification ID.' };
    }

    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from('Notification')
      .update({ isRead: true })
      .eq('NotifID', notifId)
      .eq('AccID', auth.user.AccID);

    if (error) {
      console.error('Error marking notification as read:', error);
      return { success: false, error: 'Failed to mark notification as read.' };
    }

    return { success: true };
  } catch (err) {
    console.error('Unexpected error marking notification as read:', err);
    return { success: false, error: 'Failed to mark notification as read.' };
  }
}

export async function fetchDashboardDataAction(
  metricFilter: string,
  selectedDate?: string,
  fromIso?: string,
  toIso?: string
) {
  const emptyResponse = (username = 'User') => ({
    success: true,
    hasConnectedDevice: false,
    username,
    activeDeviceId: null,
    activeDeviceName: null,
    latestStats: {
      temperature: 0,
      soil: 0,
      sunlight: 0,
      water_lvl: 0,
      battery: 0,
      voltage: 0,
      created_at: null as string | null,
      sunlight_duration: null as number | null,
      plant: 'Unassigned',
    },
    chartHistory: [] as any[],
  });

  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return emptyResponse('User');
    }

    const cookieStore = await cookies();
    const savedDevice = getVerifiedDevice(cookieStore, auth.user.AccID);
    const activeDeviceId = savedDevice?.deviceId || null;

    if (!activeDeviceId) {
      return emptyResponse(auth.user.username);
    }

    const supabase = getSupabaseAdmin();

    const { data: latestRow, error: latestError } = await supabase
      .from('EnvParam')
      .select('temperature, soil, sunlight, water_lvl, created_at')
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
        sunlight: 0,
        water_lvl: latestRow.water_lvl ?? 0,
        battery: 0,
        voltage: 0,
        created_at: latestRow.created_at ?? null,
        sunlight_duration: savedSunlightSeconds > 0 ? savedSunlightSeconds : null,
      };
    }

    const { data: devicePlant } = await supabase
      .from('Plant')
      .select('name')
      .eq('device_id', activeDeviceId)
      .order('plantID', { ascending: false })
      .limit(1)
      .maybeSingle();

    const plantName = devicePlant?.name || 'Unassigned';

    let rangeStartIso: string;
    let rangeEndIso: string;

    const parsedFrom = fromIso ? new Date(fromIso) : null;
    const parsedTo = toIso ? new Date(toIso) : null;

    if (
      parsedFrom &&
      parsedTo &&
      !Number.isNaN(parsedFrom.getTime()) &&
      !Number.isNaN(parsedTo.getTime()) &&
      parsedFrom <= parsedTo &&
      parsedTo.getTime() - parsedFrom.getTime() <= MAX_DASHBOARD_WINDOW_MS
    ) {
      rangeStartIso = parsedFrom.toISOString();
      rangeEndIso = parsedTo.toISOString();
    } else if (selectedDate && DATE_ONLY_REGEX.test(selectedDate)) {
      const start = new Date(`${selectedDate}T00:00:00.000`);
      const end = new Date(`${selectedDate}T23:59:59.999`);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        return emptyResponse(auth.user.username);
      }
      rangeStartIso = start.toISOString();
      rangeEndIso = end.toISOString();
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

    const dataKeyMap: Record<string, string> = {
      Temperature: 'temperature',
      'Soil Moisture': 'soil',
      Sunlight: 'sunlight',
      'Water Tank': 'water_lvl',
    };

    const targetDataKey = Object.prototype.hasOwnProperty.call(dataKeyMap, metricFilter)
      ? dataKeyMap[metricFilter]
      : 'temperature';

    const { data: historyData, error: historyError } = await supabase
      .from('EnvParam')
      .select('created_at, temperature, soil, sunlight, water_lvl')
      .eq('device_id', activeDeviceId)
      .gte('created_at', rangeStartIso)
      .lte('created_at', rangeEndIso)
      .order('created_at', { ascending: true })
      .limit(1000);

    let chartHistory: any[] = [];
    if (!historyError && historyData) {
      const minuteBuckets = new Set<string>();
      let hasSubMinuteReadings = false;
      for (const item of historyData) {
        const d = new Date(item.created_at);
        if (!Number.isNaN(d.getTime())) {
          const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}`;
          if (minuteBuckets.has(key)) {
            hasSubMinuteReadings = true;
            break;
          }
          minuteBuckets.add(key);
        }
      }

      chartHistory = historyData.map((item: any) => {
        const dateObj = new Date(item.created_at);
        const dateLabel = Number.isNaN(dateObj.getTime())
          ? ''
          : dateObj.toLocaleDateString([], {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });
        const timeLabel = Number.isNaN(dateObj.getTime())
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
          voltage: 0,
          sunlight: accumulatedSunSec,
          sunlight_duration: accumulatedSunSec > 0 ? accumulatedSunSec : null,
          status: accumulatedSunSec > 0 ? 'Exposed' : 'Shaded',
        };
      });
    }

    return {
      success: true,
      hasConnectedDevice: true,
      username: auth.user.username,
      activeDeviceId,
      activeDeviceName: savedDevice?.name || activeDeviceId,
      latestStats: { ...latestStats, plant: plantName },
      chartHistory,
    };
  } catch (err) {
    console.error('Error in dashboard server action:', err);
    return { ...emptyResponse('User'), success: false };
  }
}

export async function fetchExportEnvDataAction(params: {
  rangeType: 'today' | 'week' | 'month' | 'custom';
  startDate?: string;
  endDate?: string;
}) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return {
        success: false,
        error: auth.error,
        rows: [] as ExportEnvRow[],
      };
    }

    if (!ALLOWED_EXPORT_RANGES.has(params?.rangeType)) {
      return {
        success: false,
        error: 'Invalid export range.',
        rows: [] as ExportEnvRow[],
      };
    }

    const cookieStore = await cookies();
    const savedDevice = getVerifiedDevice(cookieStore, auth.user.AccID);
    const activeDeviceId = savedDevice?.deviceId || null;

    if (!activeDeviceId) {
      return {
        success: false,
        error: 'There is currently no device connected. Please connect your device first.',
        rows: [] as ExportEnvRow[],
      };
    }

    const now = new Date();
    let fromIso: string;
    let toIso: string = now.toISOString();

    if (params.rangeType === 'today') {
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      fromIso = startOfDay.toISOString();
    } else if (params.rangeType === 'week') {
      fromIso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    } else if (params.rangeType === 'month') {
      fromIso = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    } else {
      if (
        !params.startDate ||
        !params.endDate ||
        !DATE_ONLY_REGEX.test(params.startDate) ||
        !DATE_ONLY_REGEX.test(params.endDate)
      ) {
        return {
          success: false,
          error: 'Please select a valid start date and end date.',
          rows: [] as ExportEnvRow[],
        };
      }
      const start = new Date(`${params.startDate}T00:00:00`);
      const end = new Date(`${params.endDate}T23:59:59.999`);
      if (
        Number.isNaN(start.getTime()) ||
        Number.isNaN(end.getTime()) ||
        start > end ||
        end.getTime() - start.getTime() > MAX_EXPORT_WINDOW_MS
      ) {
        return {
          success: false,
          error: 'Invalid date range (must be on or before End Date, max 366 days).',
          rows: [] as ExportEnvRow[],
        };
      }
      fromIso = start.toISOString();
      toIso = end.toISOString();
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('EnvParam')
      .select('created_at, temperature, soil, sunlight, water_lvl')
      .eq('device_id', activeDeviceId)
      .gte('created_at', fromIso)
      .lte('created_at', toIso)
      .order('created_at', { ascending: true })
      .limit(1000);

    if (error) {
      console.error('Error querying EnvParam for export:', error);
      return {
        success: false,
        error: 'Failed to load EnvParam records for export.',
        rows: [] as ExportEnvRow[],
      };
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
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      const cookieStore = await cookies();
      clearDeviceCookie(cookieStore);
      return { success: false, error: auth.error };
    }

    const cleanedName = typeof newPlant === 'string' ? newPlant.trim() : '';
    if (!cleanedName || cleanedName.length > 100) {
      return { success: false, error: 'Plant name must be between 1 and 100 characters.' };
    }

    const cookieStore = await cookies();
    const savedDevice = getVerifiedDevice(cookieStore, auth.user.AccID);
    const activeDeviceId = savedDevice?.deviceId || null;

    if (!activeDeviceId || activeDeviceId === 'ESP32-WIFIMANAGER-AP') {
      return { success: false, error: 'Connect an ESP32 device before renaming its plant.' };
    }

    const supabase = getSupabaseAdmin();
    const { data: existingDevicePlant } = await supabase
      .from('Plant')
      .select('plantID')
      .eq('device_id', activeDeviceId)
      .order('plantID', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingDevicePlant) {
      const { error } = await supabase
        .from('Plant')
        .update({ name: cleanedName })
        .eq('plantID', existingDevicePlant.plantID);

      if (error) {
        console.error('Error updating plant table:', error);
        return { success: false, error: 'Failed to update plant name.' };
      }
    } else {
      const { error } = await supabase
        .from('Plant')
        .insert([{ name: cleanedName, device_id: activeDeviceId }]);

      if (error) {
        console.error('Error inserting plant table:', error);
        return { success: false, error: 'Failed to save plant name.' };
      }
    }

    return { success: true };
  } catch (err) {
    console.error('Unexpected error updating plant name:', err);
    return { success: false, error: 'Unexpected error occurred.' };
  }
}

export async function refreshSessionActivityAction() {
  try {
    const cookieStore = await cookies();
    const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!rawToken) {
      clearAuthCookies(cookieStore);
      return { success: false, unauthenticated: true };
    }

    const session = decodeVerifiedSessionIgnoringExpiry(rawToken);
    if (!session) {
      clearAuthCookies(cookieStore);
      return { success: false, unauthenticated: true };
    }

    const supabase = getSupabaseAdmin();
    if (isSessionExpired(session)) {
      clearAuthCookies(cookieStore);
      await supabase
        .from('UserAcc')
        .update({ last_seen: null })
        .eq('AccID', session.accId);
      return { success: false, expired: true };
    }

    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, username, status')
      .eq('AccID', session.accId)
      .maybeSingle();

    if (error || !user || isDeactivatedStatus(user.status)) {
      clearAuthCookies(cookieStore);
      return { success: false, deactivated: true };
    }

    const refreshedToken = createSessionToken({
      accId: user.AccID,
      username: user.username,
      lastActiveMs: Date.now(),
    });

    cookieStore.set({
      name: SESSION_COOKIE_NAME,
      value: refreshedToken,
      ...getCookieOptions(SESSION_IDLE_TIMEOUT_SECONDS),
    });
    cookieStore.set({
      name: LEGACY_LAST_ACTIVE_COOKIE,
      value: '',
      ...getCookieOptions(0),
    });

    const verifiedDevice = getVerifiedDevice(cookieStore, user.AccID);
    if (verifiedDevice) {
      cookieStore.set({
        name: DEVICE_COOKIE_NAME,
        value: createDeviceToken(user.AccID, verifiedDevice),
        ...getCookieOptions(SESSION_IDLE_TIMEOUT_SECONDS),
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
    const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!rawToken) {
      clearAuthCookies(cookieStore);
      return { success: false, unauthenticated: true };
    }

    const session = decodeVerifiedSessionIgnoringExpiry(rawToken);
    if (!session) {
      clearAuthCookies(cookieStore);
      return { success: false, unauthenticated: true };
    }

    const supabase = getSupabaseAdmin();
    if (isSessionExpired(session)) {
      clearAuthCookies(cookieStore);
      await supabase
        .from('UserAcc')
        .update({ last_seen: null })
        .eq('AccID', session.accId);
      return { success: false, expired: true };
    }

    const { data, error } = await supabase
      .from('UserAcc')
      .select('AccID, username, role, profile, status')
      .eq('AccID', session.accId)
      .maybeSingle();

    if (error) {
      console.error('Layout user query error:', error);
      return { success: false };
    }

    if (!data || isDeactivatedStatus(data.status)) {
      clearAuthCookies(cookieStore);
      return { success: false, deactivated: true };
    }

    await supabase
      .from('UserAcc')
      .update({ last_seen: new Date().toISOString() })
      .eq('AccID', data.AccID);

    let notificationsCreated = 0;
    const savedDevice = getVerifiedDevice(cookieStore, data.AccID);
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

    // Fetch notifications server-side so browser code never queries Notification directly
    const [{ count: unreadCount }, { data: recentNotifications }] = await Promise.all([
      supabase
        .from('Notification')
        .select('NotifID', { count: 'exact', head: true })
        .eq('AccID', data.AccID)
        .eq('isRead', false),
      supabase
        .from('Notification')
        .select('NotifID, created_at, desc, AccID, isRead')
        .eq('AccID', data.AccID)
        .eq('isRead', false)
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

    return {
      success: true,
      userData: {
        AccID: data.AccID,
        username: data.username,
        role: data.role,
        profile: sanitizeImageUrl(data.profile),
        status: data.status,
      },
      notificationsCreated,
      unreadCount: unreadCount ?? 0,
      recentNotifications: recentNotifications ?? [],
    };
  } catch (err) {
    console.error('Layout data fetch error:', err);
    return { success: false };
  }
}

export async function fetchRegisteredEsp32DevicesAction(): Promise<Esp32DeviceItem[]> {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return [];
    }

    const supabase = getSupabaseAdmin();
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
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return { success: true, savedDevice: null };
    }

    const cookieStore = await cookies();
    const parsed = getVerifiedDevice(cookieStore, auth.user.AccID);
    if (!parsed) {
      return { success: true, savedDevice: null };
    }

    const supabase = getSupabaseAdmin();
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
    const auth = await requireAuthenticatedUser();
    const cookieStore = await cookies();
    if (!auth.authorized) {
      clearDeviceCookie(cookieStore);
      return { success: false, error: auth.error };
    }

    const deviceId = typeof payload?.deviceId === 'string' ? payload.deviceId.trim() : '';
    if (!DEVICE_ID_REGEX.test(deviceId)) {
      return { success: false, error: 'Invalid device ID format.' };
    }

    const rawName = typeof payload.name === 'string' ? payload.name.trim() : '';
    const cleanName = (rawName || deviceId).slice(0, 80);
    const apSsid = (typeof payload.apSsid === 'string' ? payload.apSsid.trim() : '').slice(0, 64) || 'Sproutly-Setup';
    const rawIp = typeof payload.portalIp === 'string' ? payload.portalIp.trim() : '';
    const portalIp = isValidIpv4(rawIp) ? rawIp : '192.168.4.1';
    const wifiSsid =
      typeof payload.wifiSsid === 'string' && payload.wifiSsid.trim()
        ? payload.wifiSsid.trim().slice(0, 64)
        : null;
    const source: 'wifimanager-portal' | 'realtime-presence' =
      payload.source === 'wifimanager-portal' ? 'wifimanager-portal' : 'realtime-presence';

    const supabase = getSupabaseAdmin();
    const { data: existingDevice } = await supabase
      .from('Devices')
      .select('device_id, name')
      .eq('device_id', deviceId)
      .maybeSingle();

    let resolvedName = cleanName;

    if (!existingDevice) {
      const { error: insertError } = await supabase.from('Devices').insert({
        device_id: deviceId,
        name: cleanName,
      });
      if (insertError) {
        console.error('Devices insert error:', insertError);
        return { success: false, error: 'Failed to register ESP32 device.' };
      }
    } else if (isAdminRole(auth.user.role) && rawName && rawName !== existingDevice.name) {
      const { error: updateError } = await supabase
        .from('Devices')
        .update({ name: cleanName })
        .eq('device_id', deviceId);
      if (updateError) {
        console.error('Devices update error:', updateError);
        return { success: false, error: 'Failed to update ESP32 device.' };
      }
    } else {
      resolvedName = existingDevice.name || cleanName;
    }

    const connectedRecord: Esp32DeviceItem = {
      deviceId,
      name: resolvedName,
      apSsid,
      portalIp,
      wifiSsid,
      status: source === 'wifimanager-portal' ? 'Captive Portal Active' : 'Online',
      lastSeen: new Date().toISOString(),
      source,
    };

    cookieStore.set({
      name: DEVICE_COOKIE_NAME,
      value: createDeviceToken(auth.user.AccID, connectedRecord),
      ...getCookieOptions(SESSION_IDLE_TIMEOUT_SECONDS),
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
    clearDeviceCookie(cookieStore);
    return { success: true };
  } catch (err) {
    console.error('Error disconnecting ESP32 device:', err);
    return { success: false };
  }
}