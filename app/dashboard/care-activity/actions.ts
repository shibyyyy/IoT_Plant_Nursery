// app/dashboard/care-activity/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseKey);

const avatarColors = [
  'bg-[#6fe6ff]',
  'bg-[#d8fb6b]',
  'bg-[#ff7b7b]',
  'bg-[#b19fff]',
  'bg-[#ffd166]',
];

export async function fetchCareActivitiesAction() {
  try {
    // 1. Fetch CareAct rows ordered by latest
    const { data: careActs, error: careError } = await supabase
      .from('CareAct')
      .select('*')
      .order('created_at', { ascending: false });

    if (careError || !careActs) {
      console.error('Error fetching CareAct:', careError);
      return { success: false, activities: [], users: [] };
    }

    // 2. Fetch UserAcc rows matching your exact schema columns (AccID, username, email, role, profile)
    const { data: usersData, error: userError } = await supabase
      .from('UserAcc')
      .select('AccID, username, profile');

    if (userError) {
      console.error('Error fetching UserAcc:', userError);
    }

    // Create a lookup map using AccID
    const userMap = new Map();
    if (usersData) {
      usersData.forEach((u: any) => {
        if (u.AccID !== undefined) {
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
        ? item.created_at
        : dateObj.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) +
          ' - ' +
          dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const userInfo = userMap.get(Number(item.AccID));
      const username = userInfo?.username || `User #${item.AccID || 'Unknown'}`;
      const userImage = userInfo?.image || null;

      return {
        id: item.id || item.CareActID,
        user: username,
        userImage: userImage,
        description: item.desc || 'No description provided',
        datetime: timeStr,
        rawDate: item.created_at,
        color: avatarColors[index % avatarColors.length],
      };
    });

    const uniqueUsers = Array.from(new Set(formattedActivities.map((a: any) => a.user))) as string[];

    return { success: true, activities: formattedActivities, users: uniqueUsers };
  } catch (err) {
    console.error('Unexpected error fetching care activities:', err);
    return { success: false, activities: [], users: [] };
  }
}