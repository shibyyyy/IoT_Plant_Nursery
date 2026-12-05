// app/dashboard/care-activity/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { getSavedEsp32LinkAction } from '../actions';

const avatarColors = [
  'bg-[#6fe6ff]',
  'bg-[#d8fb6b]',
  'bg-[#ff7b7b]',
  'bg-[#b19fff]',
  'bg-[#ffd166]',
];

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase server configuration.');
  }
  return createClient(supabaseUrl, supabaseKey);
};

export async function fetchCareActivitiesAction() {
  try {
    const savedRes = await getSavedEsp32LinkAction();
    const rawDeviceId = savedRes?.success ? savedRes.savedDevice?.deviceId ?? null : null;
    const activeDeviceId = typeof rawDeviceId === 'string' ? rawDeviceId.trim() : null;
    const activeDeviceName = savedRes?.success ? savedRes.savedDevice?.name ?? null : null;

    if (!activeDeviceId) {
      return {
        success: true,
        hasConnectedDevice: false,
        activeDeviceId: null,
        activeDeviceName: null,
        plantName: null,
        activities: [],
        users: [],
      };
    }

    const supabase = getSupabase();

    // Resolve the current plant name associated with the connected device
    let plantName: string | null = null;
    if (activeDeviceId !== 'ESP32-WIFIMANAGER-AP') {
      const { data: latestEnv } = await supabase
        .from('EnvParam')
        .select('plant')
        .eq('device_id', activeDeviceId)
        .not('plant', 'is', null)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      plantName = latestEnv?.plant || null;
    }

    // 1. Fetch CareAct entity rows filtered by the active device_id
    let careQuery = supabase
      .from('CareAct')
      .select('*')
      .order('created_at', { ascending: false });

    if (activeDeviceId !== 'ESP32-WIFIMANAGER-AP') {
      careQuery = careQuery.eq('device_id', activeDeviceId);
    }

    const { data: careActs, error: careError } = await careQuery;

    if (careError || !careActs) {
      console.error('Error fetching CareAct:', careError);
      return {
        success: false,
        error: careError?.message || 'Failed to load CareAct records.',
        hasConnectedDevice: true,
        activeDeviceId,
        activeDeviceName,
        plantName,
        activities: [],
        users: [],
      };
    }

    // 2. Fetch UserAcc rows matching schema columns (AccID, username, profile)
    const { data: usersData, error: userError } = await supabase
      .from('UserAcc')
      .select('AccID, username, profile');

    if (userError) {
      console.error('Error fetching UserAcc:', userError);
    }

    const userMap = new Map<number, { username: string; image: string | null }>();
    if (usersData) {
      usersData.forEach((u: any) => {
        if (u.AccID !== undefined && u.AccID !== null) {
          userMap.set(Number(u.AccID), {
            username: u.username || `User #${u.AccID}`,
            image: u.profile || null,
          });
        }
      });
    }

    const formattedActivities = careActs.map((item: any, index: number) => {
      const dateObj = new Date(item.created_at);
      const timeStr = isNaN(dateObj.getTime())
        ? item.created_at || 'Unknown date'
        : dateObj.toLocaleDateString('en-US', {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          }) +
          ' - ' +
          dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const userInfo = userMap.get(Number(item.AccID));
      const username = userInfo?.username || `User #${item.AccID || 'Unknown'}`;
      const userImage = userInfo?.image || null;

      return {
        id: item.CareActID ?? item.id ?? item.careact_id ?? `care-${index}`,
        accId: item.AccID ?? null,
        user: username,
        userImage,
        description: item.desc || 'No description provided',
        datetime: timeStr,
        rawDate: item.created_at,
        deviceId: item.device_id ?? activeDeviceId,
        plantName,
        color: avatarColors[index % avatarColors.length],
      };
    });

    const uniqueUsers = Array.from(new Set(formattedActivities.map((a: any) => a.user))) as string[];

    return {
      success: true,
      hasConnectedDevice: true,
      activeDeviceId,
      activeDeviceName,
      plantName,
      activities: formattedActivities,
      users: uniqueUsers,
    };
  } catch (err: any) {
    console.error('Unexpected error fetching care activities:', err);
    return {
      success: false,
      error: err?.message || 'Unexpected error fetching care activities.',
      hasConnectedDevice: false,
      activeDeviceId: null,
      activeDeviceName: null,
      plantName: null,
      activities: [],
      users: [],
    };
  }
}