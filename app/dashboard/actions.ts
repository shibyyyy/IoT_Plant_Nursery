// app/dashboard/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseKey);

export async function fetchDashboardDataAction(metricFilter: string) {
  try {
    const cookieStore = await cookies();
    const loggedInUsername = cookieStore.get('sproutly_session')?.value;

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
      water_lvl: 50
    };

    if (!latestError && latestData && latestData.length > 0) {
      const row = latestData[0];
      latestStats = {
        temperature: row.temperature ?? 24.0,
        soil: row.soil ?? 65,
        rain: row.rain ?? 0,
        water_lvl: row.water_lvl ?? 50
      };
    }

    // 2. Fetch history records for the trends chart (Last 30 entries to guarantee chart visibility)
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
      // Reverse array so oldest is on the left and newest is on the right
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
      latestStats,
      chartHistory
    };
  } catch (err) {
    console.error("Error in dashboard server action:", err);
    return {
      success: false,
      username: 'User',
      latestStats: { temperature: 24.0, soil: 65, rain: 0, water_lvl: 50 },
      chartHistory: []
    };
  }
}

// Action to securely fetch layout user data bypassing httpOnly restrictions
export async function fetchLayoutUserDataAction() {
  try {
    const cookieStore = await cookies();
    const loggedInUsername = cookieStore.get('sproutly_session')?.value;

    if (!loggedInUsername) return { success: false };

    const { data, error } = await supabase
      .from('UserAcc')
      .select('AccID, username, role')
      .eq('username', loggedInUsername)
      .maybeSingle();

    if (error || !data) return { success: false };

    // HEARTBEAT: Automatically update last_seen for ANY logged-in user globally across all dashboard pages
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