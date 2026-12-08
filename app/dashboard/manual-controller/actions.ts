// app/dashboard/manual-controller/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { getSavedEsp32LinkAction } from '../actions';

const MANUAL_LOCK_TIMEOUT_SECONDS = 100;
const MAX_ACTIVITY_DESC_LENGTH = 200;

export interface LiveSensorReading {
  id?: string | number;
  temperature: number;
  soil: number;
  sunlight: number;
  water_lvl: number;
  timestamp: number;
  isoTime: string;
  source: 'esp32-stream' | 'esp32-http';
}

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase server configuration.');
  }
  return createClient(supabaseUrl, supabaseKey);
};

async function getLoggedInAccID(): Promise<number | null> {
  try {
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value?.trim();
    if (!sessionUsername) return null;

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('UserAcc')
      .select('AccID')
      .ilike('username', sessionUsername)
      .maybeSingle();

    if (error || !data) return null;
    return data.AccID;
  } catch (err) {
    console.error('Error resolving session AccID:', err);
    return null;
  }
}

async function getActiveDeviceId(): Promise<string | null> {
  try {
    const savedRes = await getSavedEsp32LinkAction();
    const deviceId = savedRes?.success ? savedRes.savedDevice?.deviceId ?? null : null;
    if (!deviceId || deviceId === 'ESP32-WIFIMANAGER-AP') {
      return null;
    }
    return deviceId;
  } catch (err) {
    console.error('Error resolving active device_id:', err);
    return null;
  }
}

function parseRawSensorJson(raw: any): LiveSensorReading | null {
  if (!raw || typeof raw !== 'object') return null;

  const payload =
    raw.data && typeof raw.data === 'object'
      ? raw.data
      : raw.sensors && typeof raw.sensors === 'object'
      ? raw.sensors
      : raw.reading && typeof raw.reading === 'object'
      ? raw.reading
      : raw;

  const rawTemp = payload.temperature ?? payload.temp ?? payload.t;
  const rawSoil =
    payload.soil ?? payload.soil_moisture ?? payload.soilMoisture ?? payload.moisture;
  const rawSun = payload.sunlight ?? payload.sun ?? payload.light ?? payload.is_sunny;
  const rawWater =
    payload.water_lvl ??
    payload.waterLvl ??
    payload.water_level ??
    payload.waterLevel ??
    payload.water ??
    payload.tank;

  if (
    rawTemp === undefined &&
    rawSoil === undefined &&
    rawSun === undefined &&
    rawWater === undefined
  ) {
    return null;
  }

  const temperature = Number(rawTemp ?? 0);
  const soil = Number(rawSoil ?? 0);
  const sunlight =
    typeof rawSun === 'boolean' ? (rawSun ? 1 : 0) : Number(rawSun ?? 0) > 0 ? 1 : 0;
  const water_lvl = Number(rawWater ?? 0);

  if (!Number.isFinite(temperature) || !Number.isFinite(soil) || !Number.isFinite(water_lvl)) {
    return null;
  }

  const now = Date.now();
  return {
    temperature,
    soil,
    sunlight,
    water_lvl,
    timestamp: now,
    isoTime: new Date(now).toISOString(),
    source: 'esp32-http',
  };
}

export async function getGlobalManualStateAction() {
  try {
    const supabase = getSupabase();
    const currentAccID = await getLoggedInAccID();

    const { data: activeHolders, error } = await supabase
      .from('UserAcc')
      .select('AccID, username, is_global_manual, manual_updated_at')
      .eq('is_global_manual', true)
      .order('manual_updated_at', { ascending: false });

    if (error) throw error;

    const holders = Array.isArray(activeHolders) ? activeHolders : [];
    if (holders.length === 0) {
      return {
        success: true,
        isManualActive: false,
        holderAccID: null,
        holderUsername: null,
        currentAccID,
      };
    }

    const primary = holders[0];
    const nowMs = Date.now();
    const lastUpdatedMs = primary.manual_updated_at
      ? new Date(primary.manual_updated_at).getTime()
      : 0;
    const elapsedSeconds = (nowMs - lastUpdatedMs) / 1000;

    if (!lastUpdatedMs || elapsedSeconds > MANUAL_LOCK_TIMEOUT_SECONDS) {
      const holderIds = holders.map((h) => h.AccID);
      await supabase
        .from('UserAcc')
        .update({ is_global_manual: false, manual_updated_at: null })
        .in('AccID', holderIds);

      const timeoutDesc =
        'System automatically reverted to Automatic control due to 10s timeout (Equipment reset to OFF)';
      const nowIso = new Date(nowMs).toISOString();
      const activeDeviceId = await getActiveDeviceId();

      if (activeDeviceId) {
        await supabase.from('CareAct').insert([
          {
            desc: timeoutDesc,
            AccID: primary.AccID,
            device_id: activeDeviceId,
            created_at: nowIso,
          },
        ]);
        revalidatePath('/dashboard/care-activity');
      }

      return {
        success: true,
        isManualActive: false,
        holderAccID: null,
        holderUsername: null,
        currentAccID,
      };
    }

    if (holders.length > 1) {
      const duplicateIds = holders.slice(1).map((h) => h.AccID);
      await supabase
        .from('UserAcc')
        .update({ is_global_manual: false, manual_updated_at: null })
        .in('AccID', duplicateIds);
    }

    return {
      success: true,
      isManualActive: true,
      holderAccID: primary.AccID,
      holderUsername: primary.username,
      currentAccID,
    };
  } catch (err: any) {
    console.error('Error fetching global manual state:', err);
    return {
      success: false,
      isManualActive: false,
      holderAccID: null,
      holderUsername: null,
      currentAccID: null,
    };
  }
}

export async function handleModeToggleAction(isManual: boolean) {
  try {
    const accID = await getLoggedInAccID();
    if (!accID) return { success: false, error: 'Not authenticated' };

    const supabase = getSupabase();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (isManual) {
      const { data: activeHolders, error: holderError } = await supabase
        .from('UserAcc')
        .select('AccID, username, manual_updated_at')
        .eq('is_global_manual', true)
        .order('manual_updated_at', { ascending: false });

      if (holderError) throw holderError;

      const otherActiveHolder = (activeHolders || []).find((holder) => {
        if (holder.AccID === accID) return false;
        const updatedMs = holder.manual_updated_at
          ? new Date(holder.manual_updated_at).getTime()
          : 0;
        return updatedMs > 0 && (nowMs - updatedMs) / 1000 <= MANUAL_LOCK_TIMEOUT_SECONDS;
      });

      if (otherActiveHolder) {
        return {
          success: false,
          lockedByOther: true,
          holderUsername: otherActiveHolder.username,
          error: `Manual override is currently active and locked by '${otherActiveHolder.username}'.`,
        };
      }

      await supabase
        .from('UserAcc')
        .update({ is_global_manual: false, manual_updated_at: null })
        .neq('AccID', accID)
        .eq('is_global_manual', true);

      const { error: lockError } = await supabase
        .from('UserAcc')
        .update({ is_global_manual: true, manual_updated_at: nowIso })
        .eq('AccID', accID);

      if (lockError) throw lockError;
    } else {
      const { error: releaseError } = await supabase
        .from('UserAcc')
        .update({ is_global_manual: false, manual_updated_at: null })
        .eq('AccID', accID);

      if (releaseError) throw releaseError;
    }

    const description = isManual
      ? 'System switched to Manual control'
      : 'System switched to Automatic control (Equipment reset to OFF)';
    const activeDeviceId = await getActiveDeviceId();

    if (activeDeviceId) {
      await supabase.from('CareAct').insert([
        {
          desc: description,
          AccID: accID,
          device_id: activeDeviceId,
          created_at: nowIso,
        },
      ]);
      revalidatePath('/dashboard/care-activity');
    }

    revalidatePath('/dashboard/manual-controller');
    return { success: true };
  } catch (err: any) {
    console.error('Unexpected error in server action:', err);
    return { success: false, error: err?.message || 'Failed to toggle control mode.' };
  }
}

export async function logCareActivityAction(description: string) {
  try {
    const accID = await getLoggedInAccID();
    if (!accID) return { success: false, error: 'Not authenticated' };

    const cleanDesc = typeof description === 'string' ? description.trim() : '';
    if (!cleanDesc || cleanDesc.length > MAX_ACTIVITY_DESC_LENGTH) {
      return { success: false, error: 'Invalid activity description.' };
    }

    const activeDeviceId = await getActiveDeviceId();
    if (!activeDeviceId) {
      return { success: false, error: 'No connected device found for care activity.' };
    }

    const supabase = getSupabase();
    const nowIso = new Date().toISOString();

    await supabase
      .from('UserAcc')
      .update({ manual_updated_at: nowIso })
      .eq('AccID', accID)
      .eq('is_global_manual', true);

    const { error: insertError } = await supabase.from('CareAct').insert([
      {
        desc: cleanDesc,
        AccID: accID,
        device_id: activeDeviceId,
        created_at: nowIso,
      },
    ]);

    if (insertError) throw insertError;

    revalidatePath('/dashboard/care-activity');
    return { success: true };
  } catch (err: any) {
    console.error('Unexpected error in server action:', err);
    return { success: false, error: err?.message || 'Failed to log care activity.' };
  }
}

/**
 * Fetches only brand-new real-time sensor packets emitted after `sinceIso`
 * (never loads historical database archives).
 */
export async function fetchLiveSensorReadingAction(sinceIso?: string) {
  try {
    const savedRes = await getSavedEsp32LinkAction();
    const savedDevice = savedRes?.success ? savedRes.savedDevice ?? null : null;
    const activeDeviceId = savedDevice?.deviceId ?? null;

    if (!activeDeviceId) {
      return {
        success: true,
        hasConnectedDevice: false,
        activeDeviceId: null,
        readings: [] as LiveSensorReading[],
      };
    }

    // 1. If a non-captive-portal LAN IP is configured on the device, try direct HTTP first
    const portalIp = (savedDevice?.portalIp || '').trim();
    if (portalIp && portalIp !== '192.168.4.1') {
      const baseUrl =
        portalIp.startsWith('http://') || portalIp.startsWith('https://')
          ? portalIp.replace(/\/+$/, '')
          : `http://${portalIp}`;

      for (const path of ['/sensors', '/api/sensors', '/readings', '/data', '/live']) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 1000);
        try {
          const res = await fetch(`${baseUrl}${path}`, {
            method: 'GET',
            cache: 'no-store',
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          if (res.ok) {
            const parsed = parseRawSensorJson(await res.json());
            if (parsed) {
              return {
                success: true,
                hasConnectedDevice: true,
                activeDeviceId,
                readings: [parsed],
              };
            }
          }
        } catch {
          clearTimeout(timeoutId);
        }
      }
    }

    // 2. Otherwise read only newly arrived real-time sensor packets after `sinceIso`
    const supabase = getSupabase();
    const cutoffIso =
      sinceIso && !Number.isNaN(new Date(sinceIso).getTime())
        ? sinceIso
        : new Date(Date.now() - 15_000).toISOString();

    let query = supabase
      .from('EnvParam')
      .select('created_at, temperature, soil, sunlight, water_lvl')
      .gt('created_at', cutoffIso)
      .order('created_at', { ascending: true })
      .limit(20);

    if (activeDeviceId !== 'ESP32-WIFIMANAGER-AP') {
      query = query.eq('device_id', activeDeviceId);
    }

    const { data, error } = await query;

    if (error || !data) {
      return {
        success: true,
        hasConnectedDevice: true,
        activeDeviceId,
        readings: [] as LiveSensorReading[],
      };
    }

    const readings: LiveSensorReading[] = data.map((row: any) => {
      const ts = new Date(row.created_at).getTime();
      return {
        temperature: Number(row.temperature ?? 0),
        soil: Number(row.soil ?? 0),
        sunlight: Number(row.sunlight ?? 0) > 0 ? 1 : 0,
        water_lvl: Number(row.water_lvl ?? 0),
        timestamp: Number.isFinite(ts) ? ts : Date.now(),
        isoTime: row.created_at,
        source: 'esp32-stream',
      };
    });

    return {
      success: true,
      hasConnectedDevice: true,
      activeDeviceId,
      readings,
    };
  } catch (err) {
    console.error('Error fetching live sensor stream:', err);
    return {
      success: false,
      hasConnectedDevice: false,
      activeDeviceId: null,
      readings: [] as LiveSensorReading[],
    };
  }
}

export async function fetchTelemetryAction(selectedTimeline: string, selectedParameter: string) {
  const liveRes = await fetchLiveSensorReadingAction();

  if (!liveRes.hasConnectedDevice || !liveRes.activeDeviceId) {
    return {
      success: liveRes.success,
      hasConnectedDevice: false,
      activeDeviceId: null,
      chartHistory: [],
    };
  }

  const chartHistory = liveRes.readings.map((reading) => {
    let val = 0;
    switch (selectedParameter) {
      case 'Temperature':
        val = reading.temperature;
        break;
      case 'Soil Moisture':
        val = reading.soil;
        break;
      case 'Sunlight':
      case 'Sunlight Detection':
        val = reading.sunlight;
        break;
      case 'Water Reservoir':
        val = reading.water_lvl;
        break;
    }

    const date = new Date(reading.timestamp);
    return {
      timestamp: reading.timestamp,
      time:
        selectedTimeline === '15m'
          ? date.toLocaleTimeString('en-US', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hour12: true,
            })
          : date.toLocaleTimeString('en-US', {
              hour: '2-digit',
              minute: '2-digit',
              hour12: true,
            }),
      value: val,
    };
  });

  return {
    success: true,
    hasConnectedDevice: true,
    activeDeviceId: liveRes.activeDeviceId,
    chartHistory,
  };
}