// app/dashboard/notifications/actions.ts
'use server';

import { revalidatePath } from 'next/cache';
import { getSupabaseAdmin, requireAuthenticatedUser } from '../rbac';

const MAX_NOTIFICATIONS_ROWS = 200;

export async function fetchNotificationsAction() {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return { error: 'Not authenticated', notifications: [] };
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('Notification')
      .select('NotifID, created_at, desc, AccID, isRead')
      .eq('AccID', auth.user.AccID)
      .order('created_at', { ascending: false })
      .limit(MAX_NOTIFICATIONS_ROWS);

    if (error) {
      console.error('Error fetching notifications:', error.code || error.message || 'Unknown error');
      return { error: 'Failed to fetch notifications.', notifications: [] };
    }

    return { notifications: data || [] };
  } catch (err: any) {
    console.error(
      'Unexpected error fetching notifications:',
      err?.code || err?.message || 'Unknown error'
    );
    return { error: 'An unexpected error occurred.', notifications: [] };
  }
}

export async function markNotificationAsReadAction(notifID: number) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return { error: 'Not authenticated' };
    }

    if (typeof notifID !== 'number' || !Number.isInteger(notifID) || notifID <= 0) {
      return { error: 'Invalid notification ID.' };
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('Notification')
      .update({ isRead: true })
      .eq('NotifID', notifID)
      .eq('AccID', auth.user.AccID)
      .select('NotifID');

    if (error) {
      console.error(
        'Error marking notification as read:',
        error.code || error.message || 'Unknown error'
      );
      return { error: 'Failed to update notification status.' };
    }

    if (!data || data.length === 0) {
      return { error: 'Notification not found.' };
    }

    revalidatePath('/dashboard/notifications');
    return { success: true };
  } catch (err: any) {
    console.error(
      'Unexpected error marking notification as read:',
      err?.code || err?.message || 'Unknown error'
    );
    return { error: 'An unexpected error occurred.' };
  }
}

export async function clearAllNotificationsAction() {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return { error: 'Not authenticated' };
    }

    const supabase = getSupabaseAdmin();
    const { data: deletedRows, error } = await supabase
      .from('Notification')
      .delete()
      .eq('AccID', auth.user.AccID)
      .select('NotifID');

    if (error) {
      console.error('Error clearing notifications:', error.code || error.message || 'Unknown error');
      return { error: 'Failed to clear notifications.' };
    }

    const clearedCount = Array.isArray(deletedRows) ? deletedRows.length : 0;
    if (clearedCount > 0) {
      await supabase.from('Audit').insert([
        {
          desc: `User '${auth.user.username}' cleared ${clearedCount} notification${
            clearedCount === 1 ? '' : 's'
          }`,
          AccID: auth.user.AccID,
          created_at: new Date().toISOString(),
        },
      ]);
    }

    revalidatePath('/dashboard/notifications');
    return { success: true };
  } catch (err: any) {
    console.error(
      'Unexpected error clearing notifications:',
      err?.code || err?.message || 'Unknown error'
    );
    return { error: 'An unexpected error occurred.' };
  }
}