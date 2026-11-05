// app/dashboard/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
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

    // 1. Fetch latest row for the summary cards
    const { data: latestData, error: latestError } = await supabase
      .from('EnvParam')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1);

    let latestStats = {
      temperature: 24.0,
      soil: 65,
      rain: 0,
      water_lvl: 50,
    };

    if (!latestError && latestData && latestData.length > 0) {
      const row = latestData[0];
      latestStats = {
        temperature: row.temperature ?? 24.0,
        soil: row.soil ?? 65,
        rain: row.rain ?? 0,
        water_lvl: row.water_lvl ?? 50,
      };
    }

    // 2. Fetch plant name from the Plant table (getting the first or latest record by plantID)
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

    // 3. Fetch history records for the trends chart (Last 30 entries)
    const { data: historyData, error: historyError } = await supabase
      .from('EnvParam')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(30);

    let chartHistory: any[] = [];

    const dataKeyMap: Record<string, string> = {
      'Temperature': 'temperature',
      'Soil Moisture': 'soil',
      'Rain': 'rain',
      'Water Tank': 'water_lvl'
    };

    const targetDataKey = dataKeyMap[metricFilter] || 'temperature';

    if (!historyError && historyData) {
      chartHistory = historyData.reverse().map((item) => {
        const dateObj = new Date(item.created_at);
        const timeLabel = isNaN(dateObj.getTime()) 
          ? '' 
          : dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        return {
          time: timeLabel,
          value: item[targetDataKey] ?? 0,
          status: item.rain > 0 ? 'Raining' : 'Sunny',
          duration: item.rain > 0 ? 1 : 0
        };
      });
    }

    return {
      success: true,
      username: resolvedUsername,
      latestStats: { ...latestStats, plant: plantName },
      chartHistory
    };
  } catch (err) {
    console.error("Error in dashboard server action:", err);
    return {
      success: false,
      username: 'User',
      latestStats: { temperature: 24.0, soil: 65, rain: 0, water_lvl: 50, plant: 'Letsugas' },
      chartHistory: []
    };
  }
}

export async function updatePlantNameAction(newPlant: string) {
  try {
    const supabase = getSupabase();
    
    // Check if an existing plant record exists
    const { data: existingPlant } = await supabase
      .from('Plant')
      .select('plantID')
      .order('plantID', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingPlant) {
      // Update the existing record using its plantID
      const { error } = await supabase
        .from('Plant')
        .update({ name: newPlant })
        .eq('plantID', existingPlant.plantID);

      if (error) {
        console.error("Error updating plant table:", error);
        return { success: false, error: error.message };
      }
    } else {
      // If table is empty, insert the first record
      const { error } = await supabase
        .from('Plant')
        .insert([{ name: newPlant }]);

      if (error) {
        console.error("Error inserting plant table:", error);
        return { success: false, error: error.message };
      }
    }

    return { success: true };
  } catch (err) {
    console.error("Unexpected error updating plant name:", err);
    return { success: false, error: 'Unexpected error occurred' };
  }
}

export async function fetchLayoutUserDataAction() {
  try {
    const cookieStore = await cookies();
    const loggedInUsername = cookieStore.get('sproutly_session')?.value;
    const supabase = getSupabase();

    if (!loggedInUsername) return { success: false };

    const { data, error } = await supabase
      .from('UserAcc')
      .select('AccID, username, role, profile')
      .eq('username', loggedInUsername)
      .maybeSingle();

    if (error || !data) return { success: false };

    await supabase
      .from('UserAcc')
      .update({ last_seen: new Date().toISOString() })
      .eq('username', loggedInUsername);

    return { success: true, userData: data };
  } catch (err) {
    console.error("Layout data fetch error:", err);
    return { success: false };
  }
}