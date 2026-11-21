// app/dashboard/notifications/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase server configuration.');
  }
  return createClient(supabaseUrl, supabaseKey);
};

async function getLoggedInAccount(): Promise<{ AccID: number; username: string } | null> {
  try {
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value?.trim();
    if (!sessionUsername) return null;

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('UserAcc')
      .select('AccID, username')
      .ilike('username', sessionUsername)
      .maybeSingle();

    if (error || !data) return null;
    return { AccID: data.AccID, username: data.username };
  } catch (err) {
    console.error('Error resolving session account:', err);
    return null;
  }
}

export async function fetchNotificationsAction() {
  try {
    const account = await getLoggedInAccount();
    if (!account) {
      return { error: 'Not authenticated', notifications: [] };
    }

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('Notification')
      .select('NotifID, created_at, desc, AccID, isRead')
      .eq('AccID', account.AccID)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching notifications:', error);
      return { error: 'Failed to fetch notifications.', notifications: [] };
    }

    return { notifications: data || [] };
  } catch (err) {
    console.error('Unexpected error fetching notifications:', err);
    return { error: 'An unexpected error occurred.', notifications: [] };
  }
}

export async function markNotificationAsReadAction(notifID: number) {
  try {
    const account = await getLoggedInAccount();
    if (!account) {
      return { error: 'Not authenticated' };
    }

    if (typeof notifID !== 'number' || !Number.isInteger(notifID) || notifID <= 0) {
      return { error: 'Invalid notification ID.' };
    }

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('Notification')
      .update({ isRead: true })
      .eq('NotifID', notifID)
      .eq('AccID', account.AccID)
      .select('NotifID');

    if (error) {
      console.error('Error marking notification as read:', error);
      return { error: 'Failed to update notification status.' };
    }

    if (!data || data.length === 0) {
      return { error: 'Notification not found.' };
    }

    revalidatePath('/dashboard/notifications');
    return { success: true };
  } catch (err) {
    console.error('Unexpected error marking notification as read:', err);
    return { error: 'An unexpected error occurred.' };
  }
}

export async function clearAllNotificationsAction() {
  try {
    const account = await getLoggedInAccount();
    if (!account) {
      return { error: 'Not authenticated' };
    }

    const supabase = getSupabase();
    const { data: deletedRows, error } = await supabase
      .from('Notification')
      .delete()
      .eq('AccID', account.AccID)
      .select('NotifID');

    if (error) {
      console.error('Error clearing notifications:', error);
      return { error: 'Failed to clear notifications.' };
    }

    const clearedCount = Array.isArray(deletedRows) ? deletedRows.length : 0;
    if (clearedCount > 0) {
      await supabase.from('Audit').insert([
        {
          desc: `User '${account.username}' cleared ${clearedCount} notification${
            clearedCount === 1 ? '' : 's'
          }`,
          AccID: account.AccID,
          created_at: new Date().toISOString(),
        },
      ]);
    }

    revalidatePath('/dashboard/notifications');
    return { success: true };
  } catch (err) {
    console.error('Unexpected error clearing notifications:', err);
    return { error: 'An unexpected error occurred.' };
  }
}