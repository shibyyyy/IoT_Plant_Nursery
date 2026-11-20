// app/dashboard/notifications/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return createClient(supabaseUrl, supabaseKey);
};

export async function fetchNotificationsAction() {
  try {
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!sessionUsername) {
      return { error: 'Not authenticated', notifications: [] };
    }

    const supabase = getSupabase();

    // 1. Get AccID strictly for the logged-in user session cookie
    const { data: userData, error: userError } = await supabase
      .from('UserAcc')
      .select('AccID')
      .eq('username', sessionUsername)
      .maybeSingle();

    if (userError || !userData) {
      return { error: 'User account not found', notifications: [] };
    }

    // 2. Query notifications strictly filtered by the current user's AccID
    const { data: notifData, error: notifError } = await supabase
      .from('Notification')
      .select('*')
      .eq('AccID', userData.AccID)
      .order('created_at', { ascending: false });

    if (notifError || !notifData) {
      return { error: 'Failed to fetch notifications', notifications: [] };
    }

    return { success: true, notifications: notifData };
  } catch (err) {
    console.error('Unexpected error fetching notifications:', err);
    return { error: 'An unexpected error occurred.', notifications: [] };
  }
}

export async function markNotificationAsReadAction(notifID: number) {
  try {
    const supabase = getSupabase();
    const { error } = await supabase
      .from('Notification')
      .update({ isRead: true })
      .eq('NotifID', notifID);

    if (error) {
      return { error: 'Failed to mark notification as read.' };
    }

    return { success: true };
  } catch (err) {
    console.error('Unexpected error updating notification:', err);
    return { error: 'An unexpected error occurred.' };
  }
}

export async function clearAllNotificationsAction() {
  try {
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!sessionUsername) {
      return { error: 'Not authenticated' };
    }

    const supabase = getSupabase();

    // 1. Resolve AccID for the logged-in user session
    const { data: userData, error: userError } = await supabase
      .from('UserAcc')
      .select('AccID')
      .eq('username', sessionUsername)
      .maybeSingle();

    if (userError || !userData) {
      return { error: 'User account not found' };
    }

    // 2. Delete all notifications belonging strictly to this user's AccID
    const { error: deleteError } = await supabase
      .from('Notification')
      .delete()
      .eq('AccID', userData.AccID);

    if (deleteError) {
      console.error('Error clearing notifications:', deleteError);
      return { error: 'Failed to clear notifications.' };
    }

    return { success: true };
  } catch (err) {
    console.error('Unexpected error clearing notifications:', err);
    return { error: 'An unexpected error occurred.' };
  }
}