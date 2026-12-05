// app/dashboard/manual-controller/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { getSavedEsp32LinkAction } from '../actions';

const MANUAL_LOCK_TIMEOUT_SECONDS = 10;
const MAX_ACTIVITY_DESC_LENGTH = 200;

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

    // 10-second idle timeout expiration check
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

    // Clean up any duplicate lock rows if multiple were ever set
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

      // Release any expired/stale locks on other accounts before taking lock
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

export async function fetchTelemetryAction(selectedTimeline: string, selectedParameter: string) {
  try {
    const savedRes = await getSavedEsp32LinkAction();
    const activeDeviceId = savedRes?.success ? savedRes.savedDevice?.deviceId ?? null : null;

    if (!activeDeviceId) {
      return {
        success: true,
        hasConnectedDevice: false,
        activeDeviceId: null,
        chartHistory: [],
      };
    }

    const supabase = getSupabase();
    const nowMs = Date.now();

    let offsetMs = 24 * 60 * 60 * 1000; // Default to 24h
    if (selectedTimeline === '15m') offsetMs = 15 * 60 * 1000;
    else if (selectedTimeline === '1h') offsetMs = 60 * 60 * 1000;
    else if (selectedTimeline === '6h') offsetMs = 6 * 60 * 60 * 1000;

    const timeAgoIso = new Date(nowMs - offsetMs).toISOString();

    let query = supabase
      .from('EnvParam')
      .select('created_at, temperature, soil, sunlight, water_lvl')
      .gte('created_at', timeAgoIso)
      .order('created_at', { ascending: false })
      .limit(50);

    if (activeDeviceId !== 'ESP32-WIFIMANAGER-AP') {
      query = query.eq('device_id', activeDeviceId);
    }

    const { data, error } = await query;

    if (error || !data) {
      return {
        success: false,
        hasConnectedDevice: true,
        activeDeviceId,
        chartHistory: [],
      };
    }

    const envData = data.reverse();

    const chartHistory = envData.map((record: any) => {
      const date = new Date(record.created_at);
      let val = 0;

      switch (selectedParameter) {
        case 'Temperature':
          val = record.temperature ?? 0;
          break;
        case 'Soil Moisture':
          val = record.soil ?? 0;
          break;
        case 'Sunlight':
        case 'Sunlight Detection':
          val = record.sunlight ?? 0;
          break;
        case 'Water Reservoir':
          val = record.water_lvl ?? 0;
          break;
      }

      return {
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
      activeDeviceId,
      chartHistory,
    };
  } catch (err) {
    console.error('Error fetching telemetry action:', err);
    return {
      success: false,
      hasConnectedDevice: false,
      activeDeviceId: null,
      chartHistory: [],
    };
  }
}