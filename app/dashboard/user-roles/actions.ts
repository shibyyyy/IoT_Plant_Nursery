// app/dashboard/user-roles/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  '';

const supabase = createClient(supabaseUrl, supabaseKey);

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT) || 587,
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

export async function updateLastSeenAction(username: string) {
  if (!username) return;
  try {
    await supabase
      .from('UserAcc')
      .update({ last_seen: new Date().toISOString() })
      .eq('username', username);
  } catch {
    // Silent catch to prevent background polling noise
  }
}

export async function fetchUsersDataAction(
  searchQuery = '',
  roleFilter = 'All roles',
  statusFilter = 'All statuses'
) {
  try {
    // Optimized: Fetch only non-sensitive display columns instead of '*'
    const { data: users, error } = await supabase
      .from('UserAcc')
      .select('AccID, username, email, role, status, last_seen, profile')
      .order('username', { ascending: true });

    if (error || !users) {
      throw error || new Error('Failed to fetch users');
    }

    const now = Date.now();
    let onlineCount = 0;
    let adminCount = 0;
    let pendingCount = 0;
    let deactivatedCount = 0;

    // Single pass to compute all metrics
    for (const u of users) {
      const roleLower = (u.role || '').toLowerCase();
      const statusLower = (u.status || 'Active').toLowerCase();
      const isDeactivated = ['deactivated', 'inactive', 'rejected'].includes(statusLower);
      const isPending = statusLower === 'pending';

      if (roleLower === 'administrator' || roleLower === 'admin') adminCount++;
      if (isPending) pendingCount++;
      if (isDeactivated) deactivatedCount++;

      if (!isDeactivated && !isPending && u.last_seen) {
        if (now - new Date(u.last_seen).getTime() < 30000) {
          onlineCount++;
        }
      }
    }

    const q = searchQuery.toLowerCase();
    const roleFilterLower = roleFilter.toLowerCase();
    const statusFilterLower = statusFilter.toLowerCase();

    const filteredUsers = users.filter((user) => {
      const matchesSearch =
        !q ||
        user.username?.toLowerCase().includes(q) ||
        user.email?.toLowerCase().includes(q);

      const matchesRole =
        roleFilter === 'All roles' || user.role?.toLowerCase() === roleFilterLower;

      const userStatus = (user.status || 'Active').toLowerCase();
      const matchesStatus =
        statusFilter === 'All statuses' || userStatus === statusFilterLower;

      return matchesSearch && matchesRole && matchesStatus;
    });

    return {
      success: true,
      users: filteredUsers,
      metrics: {
        totalAccounts: users.length,
        onlineCount,
        adminCount,
        pendingCount,
        deactivatedCount,
      },
    };
  } catch (err: any) {
    console.error('Error fetching users data:', err);
    return {
      success: false,
      users: [],
      metrics: {
        totalAccounts: 0,
        onlineCount: 0,
        adminCount: 0,
        pendingCount: 0,
        deactivatedCount: 0,
      },
      error: err.message,
    };
  }
}

export async function addUserAction(rawEmail: string) {
  const email = rawEmail?.trim().toLowerCase();

  if (!email) {
    return { error: 'Please enter an email address.' };
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return { error: 'Please enter a valid email address.' };
  }

  // Strip "@gmail.com" (or any "@domain") to form the default username & password
  const baseCredential = email.replace(/@gmail\.com$/i, '').split('@')[0].trim();

  if (!baseCredential) {
    return { error: 'Unable to generate username from the provided email.' };
  }

  try {
    // 1. Single-query check for duplicate email or generated username
    const { data: existingUser, error: lookupError } = await supabase
      .from('UserAcc')
      .select('email, username')
      .or(`email.ilike.${email},username.ilike.${baseCredential}`)
      .maybeSingle();

    if (lookupError) throw lookupError;

    if (existingUser) {
      if (existingUser.email?.toLowerCase() === email) {
        return { error: 'This email address is already registered.' };
      }
      return {
        error: `The generated username "${baseCredential}" is already taken by another account.`,
      };
    }

    // 2. Create default UserSettings row for the new active user
    const { data: newSetting, error: settingError } = await supabase
      .from('UserSettings')
      .insert([
        {
          readStyle: 'Statistical',
          notTemp: true,
          notSoil: true,
          notRain: true,
          notTank: true,
        },
      ])
      .select('SettingID')
      .single();

    if (settingError) throw settingError;

    // 3. Hash the derived password (same as username)
    const salt = bcrypt.genSaltSync(10);
    const hashedPassword = bcrypt.hashSync(baseCredential, salt);

    // 4. Insert the new active Staff account
    const { error: insertError } = await supabase.from('UserAcc').insert([
      {
        username: baseCredential,
        email,
        password: hashedPassword,
        role: 'Staff',
        status: 'Active',
        SettingID: newSetting?.SettingID ?? null,
      },
    ]);

    if (insertError) throw insertError;

    // 5. Email the credentials to the user
    const loginUrl = process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000';
    await transporter.sendMail({
      from: `"Sproutly Admin" <${process.env.SMTP_USER}>`,
      to: email,
      subject: 'Your Sproutly Account Credentials',
      html: `
        <div style="font-family: sans-serif; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h2 style="color: #1da055;">Welcome to Sproutly!</h2>
          <p>An administrator has created an account for you. Use the credentials below to sign in:</p>
          <div style="background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; margin: 20px 0;">
            <p style="margin: 0 0 8px 0;"><strong>Username:</strong> ${baseCredential}</p>
            <p style="margin: 0;"><strong>Temporary Password:</strong> ${baseCredential}</p>
          </div>
          <p style="margin: 24px 0;">
            <a href="${loginUrl}" style="display:inline-block;padding:12px 24px;background-color:#1da055;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold;">Login to Sproutly</a>
          </p>
          <p style="color: #666; font-size: 13px;">For security, please change your password in your profile settings after logging in.</p>
        </div>
      `,
    });

    revalidatePath('/dashboard/user-roles');
    return {
      success: true,
      message: `Account created and credentials sent to ${email}.`,
    };
  } catch (err: any) {
    console.error('Error adding user:', err);
    return { error: err.message || 'Failed to create user account.' };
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

      if (
        targetUser &&
        currentUsername &&
        targetUser.username.toLowerCase() !== currentUsername.toLowerCase()
      ) {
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

    if (
      targetUser &&
      (targetUser.role?.toLowerCase() === 'administrator' ||
        targetUser.role?.toLowerCase() === 'admin')
    ) {
      if (['deactivated', 'inactive', 'rejected'].includes(newStatus.toLowerCase())) {
        return { error: 'Administrator accounts cannot be deactivated.' };
      }
    }

    const updatePayload: any = { status: newStatus };

    if (newStatus.toLowerCase() === 'active' && (!targetUser || !targetUser.SettingID)) {
      const { data: newSetting, error: settingError } = await supabase
        .from('UserSettings')
        .insert([
          {
            readStyle: 'Statistical',
            notTemp: true,
            notSoil: true,
            notRain: true,
            notTank: true,
          },
        ])
        .select('SettingID')
        .single();

      if (settingError) {
        console.error('Error creating user settings on approval:', settingError);
      } else if (newSetting) {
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
    const { error } = await supabase.from('UserAcc').delete().eq('AccID', accId);

    if (error) throw error;
    revalidatePath('/dashboard/user-roles');
    return { success: true };
  } catch (err: any) {
    console.error('Error deleting user:', err);
    return { error: err.message };
  }
}