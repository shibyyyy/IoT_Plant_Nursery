// app/dashboard/care-activity/actions.ts
'use server';

import { getSavedEsp32LinkAction } from '../actions';
import { getSupabaseAdmin, requireAuthenticatedUser } from '../rbac';
import { sanitizeImageUrl } from '../session';

const MAX_CAREACT_ROWS = 200;
const MAX_USERACC_ROWS = 200;

const avatarColors = [
  'bg-[#6fe6ff]',
  'bg-[#d8fb6b]',
  'bg-[#ff7b7b]',
  'bg-[#b19fff]',
  'bg-[#ffd166]',
];

export async function fetchCareActivitiesAction() {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return {
        success: false,
        unauthorized: true,
        error: 'Not authenticated',
        hasConnectedDevice: false,
        activeDeviceId: null,
        activeDeviceName: null,
        plantName: null,
        activities: [],
        users: [],
      };
    }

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

    const supabase = getSupabaseAdmin();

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
      .order('created_at', { ascending: false })
      .limit(MAX_CAREACT_ROWS);

    if (activeDeviceId !== 'ESP32-WIFIMANAGER-AP') {
      careQuery = careQuery.eq('device_id', activeDeviceId);
    }

    const { data: careActs, error: careError } = await careQuery;

    if (careError || !careActs) {
      console.error('Error fetching CareAct:', careError?.code || careError?.message || 'Unknown error');
      return {
        success: false,
        error: 'Failed to load CareAct records.',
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
      .select('AccID, username, profile')
      .limit(MAX_USERACC_ROWS);

    if (userError) {
      console.error('Error fetching UserAcc:', userError.code || userError.message || 'Unknown error');
    }

    const userMap = new Map<number, { username: string; image: string | null }>();
    if (usersData) {
      usersData.forEach((u: any) => {
        if (u.AccID !== undefined && u.AccID !== null) {
          userMap.set(Number(u.AccID), {
            username: u.username || `User #${u.AccID}`,
            image: sanitizeImageUrl(u.profile),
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
    console.error(
      'Unexpected error fetching care activities:',
      err?.code || err?.message || 'Unknown error'
    );
    return {
      success: false,
      error: 'Unexpected error fetching care activities.',
      hasConnectedDevice: false,
      activeDeviceId: null,
      activeDeviceName: null,
      plantName: null,
      activities: [],
      users: [],
    };
  }
}