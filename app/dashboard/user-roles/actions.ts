// app/dashboard/user-roles/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';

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

export async function fetchUsersDataAction(searchQuery = '', roleFilter = 'All roles', statusFilter = 'All statuses') {
  try {
    const { data: users, error } = await supabase
      .from('UserAcc')
      .select('*')
      .order('username', { ascending: true });

    if (error || !users) {
      throw error || new Error('Failed to fetch users');
    }

    const totalAccounts = users.length;
    
    const onlineCount = users.filter(u => {
      const isDeactivated = ['deactivated', 'inactive', 'rejected'].includes((u.status || '').toLowerCase());
      const isPending = (u.status || '').toLowerCase() === 'pending';
      if (isDeactivated || isPending || !u.last_seen) return false;

      const lastSeenTime = new Date(u.last_seen).getTime();
      const now = new Date().getTime();
      return (now - lastSeenTime) < 30000;
    }).length;

    const adminCount = users.filter(u => u.role?.toLowerCase() === 'administrator' || u.role?.toLowerCase() === 'admin').length;
    const deactivatedCount = users.filter(u => ['deactivated', 'inactive', 'rejected'].includes(u.status?.toLowerCase())).length;

    const filteredUsers = users.filter((user) => {
      const matchesSearch = 
        user.username?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        user.email?.toLowerCase().includes(searchQuery.toLowerCase());
      
      const matchesRole = 
        roleFilter === 'All roles' || user.role?.toLowerCase() === roleFilter.toLowerCase();
      
      const userStatus = user.status || 'Active';
      const matchesStatus = 
        statusFilter === 'All statuses' || userStatus.toLowerCase() === statusFilter.toLowerCase();

      return matchesSearch && matchesRole && matchesStatus;
    });

    return {
      success: true,
      users: filteredUsers,
      metrics: {
        totalAccounts,
        onlineCount,
        adminCount,
        deactivatedCount
      }
    };
  } catch (err: any) {
    console.error('Error fetching users data:', err);
    return { success: false, users: [], metrics: { totalAccounts: 0, onlineCount: 0, adminCount: 0, deactivatedCount: 0 }, error: err.message };
  }
}

export async function updateUserRoleAction(accId: any, newRole: string) {
  if (!accId) {
    return { error: 'Invalid account ID (undefined)' };
  }

  try {
    const cookieStore = await cookies();
    const currentUsername = cookieStore.get('sproutly_session')?.value;

    if (newRole.toLowerCase() === 'administrator' || newRole.toLowerCase() === 'admin') {
      const { data: targetUser } = await supabase
        .from('UserAcc')
        .select('username')
        .eq('AccID', accId)
        .single();

      if (targetUser && currentUsername && targetUser.username.toLowerCase() !== currentUsername.toLowerCase()) {
        await supabase
          .from('UserAcc')
          .update({ role: 'Staff' })
          .ilike('username', currentUsername);

        cookieStore.delete('sproutly_session');
      }
    }

    const { error } = await supabase
      .from('UserAcc')
      .update({ role: newRole })
      .eq('AccID', accId);

    if (error) throw error;
    revalidatePath('/dashboard/user-roles');
    return { success: true, demoted: !!currentUsername };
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
    const { data: targetUser } = await supabase
      .from('UserAcc')
      .select('role, SettingID, status')
      .eq('AccID', accId)
      .single();

    if (targetUser && (targetUser.role?.toLowerCase() === 'administrator' || targetUser.role?.toLowerCase() === 'admin')) {
      if (['deactivated', 'inactive', 'rejected'].includes(newStatus.toLowerCase())) {
        return { error: 'Administrator accounts cannot be deactivated.' };
      }
    }

    let updatePayload: any = { status: newStatus };

    // If the account is being approved for the first time and doesn't have a SettingID yet
    if (newStatus.toLowerCase() === 'active' && (!targetUser || !targetUser.SettingID)) {
      // 1. Insert a default row into UserSettings
      const { data: newSetting, error: settingError } = await supabase
        .from('UserSettings')
        .insert([
          { 
            readStyle: 'Statistical', 
            notTemp: true, 
            notSoil: true, 
            notRain: true, 
            notTank: true 
          }
        ])
        .select('SettingID')
        .single();

      if (settingError) {
        console.error('Error creating user settings on approval:', settingError);
      } else if (newSetting) {
        // 2. Attach the newly created SettingID to the update payload
        updatePayload.SettingID = newSetting.SettingID;
      }
    }

    const { error } = await supabase
      .from('UserAcc')
      .update(updatePayload)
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