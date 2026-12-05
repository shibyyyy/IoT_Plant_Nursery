// app/dashboard/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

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

export interface Esp32DeviceItem {
  deviceId: string;
  name: string;
  apSsid: string;
  portalIp: string;
  wifiSsid?: string | null;
  status: 'Captive Portal Active' | 'Online';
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

export async function fetchDashboardDataAction(metricFilter: string) {
  try {
    const cookieStore = await cookies();
    const loggedInUsername = cookieStore.get('sproutly_session')?.value;

    if (!hasValidSession(cookieStore)) {
      cookieStore.delete('sproutly_connected_device');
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
        .select('username')
        .eq('username', loggedInUsername)
        .single();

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

    // 1. Fetch the latest EnvParam reading scoped to the connected device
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
      latestStats = {
        temperature: latestRow.temperature ?? 0,
        soil: latestRow.soil ?? 0,
        sunlight: latestRow.sunlight ?? 0,
        water_lvl: latestRow.water_lvl ?? 0,
        battery: latestRow.battery ?? 0,
        voltage: latestRow.voltage ?? 0,
        created_at: latestRow.created_at ?? null,
        sunlight_duration: latestRow.sunlight_duration ?? null,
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

    // 3. Fetch 5-minute chart history scoped to the connected device
    let chartHistory: any[] = [];

    const dataKeyMap: Record<string, string> = {
      Temperature: 'temperature',
      'Soil Moisture': 'soil',
      Sunlight: 'sunlight',
      'Water Tank': 'water_lvl',
      Battery: 'battery',
    };

    const targetDataKey = dataKeyMap[metricFilter] || 'temperature';

    if (!latestError && latestRow) {
      let historyQuery = supabase
        .from('EnvParam')
        .select('*')
        .eq('device_id', activeDeviceId)
        .order('created_at', { ascending: false })
        .limit(30);

      if (latestRow.created_at) {
        historyQuery = historyQuery.lte('created_at', latestRow.created_at);
      }

      const { data: historyData, error: historyError } = await historyQuery;

      if (!historyError && historyData) {
        const chronological = [...historyData].reverse();

        const lastEntry = chronological[chronological.length - 1];
        if (!lastEntry || lastEntry.created_at !== latestRow.created_at) {
          chronological.push(latestRow);
        } else {
          chronological[chronological.length - 1] = latestRow;
        }

        const minuteBuckets = new Set<string>();
        let hasSubMinuteReadings = false;
        for (const item of chronological) {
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

        chartHistory = chronological.map((item) => {
          const dateObj = new Date(item.created_at);
          const timeLabel = isNaN(dateObj.getTime())
            ? ''
            : dateObj.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                ...(hasSubMinuteReadings ? { second: '2-digit' } : {}),
              });

          return {
            created_at: item.created_at ?? null,
            time: timeLabel,
            value: item[targetDataKey] ?? 0,
            voltage: item.voltage ?? 0,
            sunlight: item.sunlight ?? 0,
            sunlight_duration: item.sunlight_duration ?? null,
            status: (item.sunlight ?? 0) > 0 ? 'Exposed' : 'Shaded',
          };
        });
      }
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
      cookieStore.delete('sproutly_connected_device');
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
      .select('created_at, temperature, soil, sunlight, water_lvl, battery, voltage')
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
      battery: Number(r.battery ?? 0),
      voltage: Number(r.voltage ?? 0),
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

    return { success: true, userData: data };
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
      status: 'Online' as const,
      lastSeen: new Date().toISOString(),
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
      cookieStore.delete('sproutly_connected_device');
      return { success: true, savedDevice: null };
    }

    const parsed = parseConnectedDeviceCookie(
      cookieStore.get('sproutly_connected_device')?.value
    );
    if (!parsed) {
      cookieStore.delete('sproutly_connected_device');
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