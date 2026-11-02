// app/dashboard/user-roles/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
const supabase = createClient(supabaseUrl, supabaseKey);

export async function updateLastSeenAction(username: string) {
  if (!username) return;
  try {
    await supabase
      .from('UserAcc')
      .update({ last_seen: new Date().toISOString() })
      .eq('username', username);
  } catch (err) {
    // Silent catch to prevent background polling noise
  }
}

export async function updateUserRoleAction(accId: any, newRole: string) {
  if (!accId) {
    return { error: 'Invalid account ID (undefined)' };
  }

  try {
    const { error } = await supabase
      .from('UserAcc')
      .update({ role: newRole })
      .eq('AccID', accId);

    if (error) throw error;
    revalidatePath('/dashboard/user-roles');
    return { success: true };
  } catch (err: any) {
    console.error('Error updating role:', err);
    return { error: err.message };
  }
}

export async function updateUserStatusAction(accId: any, newStatus: string) {
  if (!accId) {
    return { error: 'Invalid account ID (undefined)' };
  }

  try {
    const { error } = await supabase
      .from('UserAcc')
      .update({ status: newStatus })
      .eq('AccID', accId);

    if (error) throw error;
    revalidatePath('/dashboard/user-roles');
    return { success: true };
  } catch (err: any) {
    console.error('Error updating status:', err);
    return { error: err.message };
  }
}

export async function deleteUserAction(accId: any) {
  if (!accId) {
    return { error: 'Invalid account ID (undefined)' };
  }

  try {
    const { error } = await supabase
      .from('UserAcc')
      .delete()
      .eq('AccID', accId);

    if (error) throw error;
    revalidatePath('/dashboard/user-roles');
    return { success: true };
  } catch (err: any) {
    console.error('Error deleting user:', err);
    return { error: err.message };
  }
}