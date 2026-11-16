// app/dashboard/manual-controller/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    '';
  return createClient(supabaseUrl, supabaseKey);
};

async function getLoggedInAccID(): Promise<number | null> {
  try {
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;
    if (!sessionUsername) return null;

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('UserAcc')
      .select('AccID')
      .eq('username', sessionUsername)
      .maybeSingle();

    if (error || !data) return null;
    return data.AccID;
  } catch (err) {
    console.error('Error resolving session AccID:', err);
    return null;
  }
}

export async function getGlobalManualStateAction() {
  try {
    const supabase = getSupabase();
    const currentAccID = await getLoggedInAccID();

    const { data, error } = await supabase
      .from('UserAcc')
      .select('AccID, username, is_global_manual, manual_updated_at')
      .eq('is_global_manual', true)
      .maybeSingle();

    if (error) throw error;

    if (data && data.manual_updated_at) {
      const lastUpdated = new Date(data.manual_updated_at).getTime();
      const now = new Date().getTime();
      const elapsedSeconds = (now - lastUpdated) / 1000;

      // 10-second idle timeout expiration check
      if (elapsedSeconds > 10) {
        await supabase
          .from('UserAcc')
          .update({ is_global_manual: false, manual_updated_at: null })
          .eq('AccID', data.AccID);

        const timeoutDesc =
          'System automatically reverted to Automatic control due to 10s timeout (Equipment reset to OFF)';
        const nowIso = new Date().toISOString();

        await supabase
          .from('CareAct')
          .insert([{ desc: timeoutDesc, AccID: data.AccID, created_at: nowIso }]);
        await supabase
          .from('Audit')
          .insert([{ desc: timeoutDesc, AccID: data.AccID, created_at: nowIso }]);

        return {
          success: true,
          isManualActive: false,
          holderAccID: null,
          holderUsername: null,
          currentAccID,
        };
      }
    }

    return {
      success: true,
      isManualActive: !!data,
      holderAccID: data ? data.AccID : null,
      holderUsername: data ? data.username : null,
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
    const nowIso = new Date().toISOString();

    if (isManual) {
      const { data: existingHolder } = await supabase
        .from('UserAcc')
        .select('AccID, username, manual_updated_at')
        .eq('is_global_manual', true)
        .maybeSingle();

      if (existingHolder && existingHolder.AccID !== accID) {
        const elapsed =
          (new Date().getTime() - new Date(existingHolder.manual_updated_at || 0).getTime()) / 1000;
        if (elapsed <= 10) {
          return {
            success: false,
            error: `Manual override is currently active and locked by '${existingHolder.username}'.`,
          };
        }
      }

      await supabase
        .from('UserAcc')
        .update({ is_global_manual: true, manual_updated_at: nowIso })
        .eq('AccID', accID);
    } else {
      await supabase
        .from('UserAcc')
        .update({ is_global_manual: false, manual_updated_at: null })
        .eq('AccID', accID);
    }

    const description = isManual
      ? 'System switched to Manual control'
      : 'System switched to Automatic control (Equipment reset to OFF)';

    await supabase.from('CareAct').insert([{ desc: description, AccID: accID, created_at: nowIso }]);
    await supabase.from('Audit').insert([{ desc: description, AccID: accID, created_at: nowIso }]);

    revalidatePath('/dashboard/manual-controller');
    return { success: true };
  } catch (err: any) {
    console.error('Unexpected error in server action:', err);
    return { success: false, error: err.message };
  }
}

export async function logCareActivityAction(description: string) {
  try {
    const accID = await getLoggedInAccID();
    if (!accID) return { success: false, error: 'Not authenticated' };

    const supabase = getSupabase();
    const nowIso = new Date().toISOString();

    await supabase
      .from('UserAcc')
      .update({ manual_updated_at: nowIso })
      .eq('AccID', accID)
      .eq('is_global_manual', true);

    await supabase.from('CareAct').insert([{ desc: description, AccID: accID, created_at: nowIso }]);
    await supabase.from('Audit').insert([{ desc: description, AccID: accID, created_at: nowIso }]);

    return { success: true };
  } catch (err: any) {
    console.error('Unexpected error in server action:', err);
    return { success: false, error: err };
  }
}

export async function fetchTelemetryAction(selectedTimeline: string, selectedParameter: string) {
  try {
    const supabase = getSupabase();
    const nowMs = Date.now();

    let offsetMs = 24 * 60 * 60 * 1000; // Default to 24h
    if (selectedTimeline === '15m') offsetMs = 15 * 60 * 1000;
    else if (selectedTimeline === '1h') offsetMs = 60 * 60 * 1000;
    else if (selectedTimeline === '6h') offsetMs = 6 * 60 * 60 * 1000;

    const timeAgoIso = new Date(nowMs - offsetMs).toISOString();

    const { data, error } = await supabase
      .from('EnvParam')
      .select('*')
      .gte('created_at', timeAgoIso)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error || !data) {
      return { success: false, chartHistory: [] };
    }

    const envData = data.reverse();

    const chartHistory = envData.map((record) => {
      const date = new Date(record.created_at);
      let val = 0;

      switch (selectedParameter) {
        case 'Temperature':
          val = record.temperature ?? record.temp ?? record.Temp ?? 0;
          break;
        case 'Soil Moisture':
          val = record.soil ?? record.soil_moisture ?? record.soilMoisture ?? 0;
          break;
        case 'Rain Detection':
          val = record.rain ?? record.rain_detection ?? record.rainDetection ?? 0;
          break;
        case 'Water Reservoir':
          val = record.water_lvl ?? record.water_level ?? record.water_reservoir ?? 0;
          break;
      }

      return {
        time:
          selectedTimeline === '15m'
            ? date.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })
            : date.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              }),
        value: val,
      };
    });

    return { success: true, chartHistory };
  } catch (err) {
    console.error('Error fetching telemetry action:', err);
    return { success: false, chartHistory: [] };
  }
}