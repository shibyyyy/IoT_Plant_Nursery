// app/dashboard/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

const SESSION_IDLE_TIMEOUT_SECONDS = 1 * 60;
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

export async function fetchDashboardDataAction(metricFilter: string) {
  try {
    const cookieStore = await cookies();
    const loggedInUsername = cookieStore.get('sproutly_session')?.value;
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

    // 1. Fetch the latest reading in EnvParam as the authoritative anchor
    const { data: latestRow, error: latestError } = await supabase
      .from('EnvParam')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    let latestStats: {
      temperature: number;
      soil: number;
      rain: number;
      water_lvl: number;
      created_at: string | null;
      rain_duration: number | null;
    } = {
      temperature: 24.0,
      soil: 65,
      rain: 0,
      water_lvl: 50,
      created_at: null,
      rain_duration: null,
    };

    if (!latestError && latestRow) {
      latestStats = {
        temperature: latestRow.temperature ?? 24.0,
        soil: latestRow.soil ?? 65,
        rain: latestRow.rain ?? 0,
        water_lvl: latestRow.water_lvl ?? 50,
        created_at: latestRow.created_at ?? null,
        rain_duration: latestRow.rain_duration ?? null,
      };
    }

    // 2. Fetch plant name from the Plant table
    let plantName = 'Letsugas';
    const { data: plantData, error: plantError } = await supabase
      .from('Plant')
      .select('name')
      .order('plantID', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!plantError && plantData && plantData.name) {
      plantName = plantData.name;
    }

    // 3. Fetch history records anchored up to the latest reading in EnvParam
    let chartHistory: any[] = [];

    const dataKeyMap: Record<string, string> = {
      Temperature: 'temperature',
      'Soil Moisture': 'soil',
      Rain: 'rain',
      'Water Tank': 'water_lvl',
    };

    const targetDataKey = dataKeyMap[metricFilter] || 'temperature';

    if (!latestError && latestRow) {
      let historyQuery = supabase
        .from('EnvParam')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30);

      if (latestRow.created_at) {
        historyQuery = historyQuery.lte('created_at', latestRow.created_at);
      }

      const { data: historyData, error: historyError } = await historyQuery;

      if (!historyError && historyData) {
        const chronological = [...historyData].reverse();

        // Guarantee the latest reading is the exact final entry in the chart
        const lastEntry = chronological[chronological.length - 1];
        if (!lastEntry || lastEntry.created_at !== latestRow.created_at) {
          chronological.push(latestRow);
        } else {
          chronological[chronological.length - 1] = latestRow;
        }

        // Include seconds on labels if multiple readings fall within the same minute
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
            rain: item.rain ?? 0,
            rain_duration: item.rain_duration ?? null,
            status: (item.rain ?? 0) > 0 ? 'Raining' : 'Sunny',
          };
        });
      }
    }

    return {
      success: true,
      username: resolvedUsername,
      latestStats: { ...latestStats, plant: plantName },
      chartHistory,
    };
  } catch (err) {
    console.error('Error in dashboard server action:', err);
    return {
      success: false,
      username: 'User',
      latestStats: {
        temperature: 24.0,
        soil: 65,
        rain: 0,
        water_lvl: 50,
        created_at: null,
        rain_duration: null,
        plant: 'Letsugas',
      },
      chartHistory: [],
    };
  }
}

export async function updatePlantNameAction(newPlant: string) {
  try {
    const supabase = getSupabase();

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
      return { success: false, unauthenticated: true };
    }

    const lastActiveMs = Number(lastActiveCookie);
    if (!Number.isFinite(lastActiveMs) || Date.now() - lastActiveMs > SESSION_IDLE_TIMEOUT_MS) {
      cookieStore.delete('sproutly_session');
      cookieStore.delete('sproutly_last_active');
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
      return { success: false, unauthenticated: true };
    }

    const lastActiveMs = Number(lastActiveCookie);
    if (!Number.isFinite(lastActiveMs) || Date.now() - lastActiveMs > SESSION_IDLE_TIMEOUT_MS) {
      cookieStore.delete('sproutly_session');
      cookieStore.delete('sproutly_last_active');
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