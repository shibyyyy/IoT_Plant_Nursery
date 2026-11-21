// app/dashboard/user-roles/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase server configuration.');
  }
  return createClient(supabaseUrl, supabaseKey);
};

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const isAdminRole = (role?: string | null) => {
  const normalized = (role || '').trim().toLowerCase();
  return normalized === 'administrator' || normalized === 'admin';
};

const isDeactivatedStatus = (status?: string | null) => {
  const normalized = (status || 'Active').trim().toLowerCase();
  return normalized === 'deactivated' || normalized === 'inactive';
};

const getTransporter = () => {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    throw new Error('SMTP email service is not configured.');
  }
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
};

export async function updateLastSeenAction(username: string) {
  const cleanUsername = typeof username === 'string' ? username.trim() : '';
  if (!cleanUsername) return;
  try {
    const supabase = getSupabase();
    await supabase
      .from('UserAcc')
      .update({ last_seen: new Date().toISOString() })
      .ilike('username', cleanUsername);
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
    const supabase = getSupabase();

    // Optimized: Fetch only non-sensitive display columns instead of '*'
    const { data: users, error } = await supabase
      .from('UserAcc')
      .select('AccID, username, email, role, status, last_seen, profile')
      .order('username', { ascending: true });

    if (error || !users) {
      throw error || new Error('Failed to fetch users');
    }

    const now = Date.now();
    let activeCount = 0;
    let onlineCount = 0;
    let adminCount = 0;
    let deactivatedCount = 0;

    // Single pass to compute Total, Online, and Deactivated account metrics
    for (const u of users) {
      const deactivated = isDeactivatedStatus(u.status);

      if (isAdminRole(u.role)) adminCount++;

      if (deactivated) {
        deactivatedCount++;
      } else {
        activeCount++;
        if (u.last_seen && now - new Date(u.last_seen).getTime() < 30000) {
          onlineCount++;
        }
      }
    }

    const q = searchQuery.trim().toLowerCase();
    const roleFilterLower = roleFilter.toLowerCase();
    const statusFilterLower = statusFilter.toLowerCase();

    const filteredUsers = users.filter((user) => {
      const matchesSearch =
        !q ||
        user.username?.toLowerCase().includes(q) ||
        user.email?.toLowerCase().includes(q);

      const matchesRole =
        roleFilter === 'All roles' || user.role?.toLowerCase() === roleFilterLower;

      const isUserDeactivated = isDeactivatedStatus(user.status);
      const matchesStatus =
        statusFilter === 'All statuses' ||
        (statusFilterLower === 'active' && !isUserDeactivated) ||
        (statusFilterLower === 'deactivated' && isUserDeactivated);

      return matchesSearch && matchesRole && matchesStatus;
    });

    return {
      success: true,
      users: filteredUsers,
      metrics: {
        totalAccounts: users.length,
        activeCount,
        onlineCount,
        adminCount,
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
        activeCount: 0,
        onlineCount: 0,
        adminCount: 0,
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
    const supabase = getSupabase();

    // 1. Parameterized checks for duplicate email or generated username
    const { data: existingByEmail, error: emailLookupError } = await supabase
      .from('UserAcc')
      .select('email')
      .ilike('email', email)
      .maybeSingle();

    if (emailLookupError) throw emailLookupError;
    if (existingByEmail) {
      return { error: 'This email address is already registered.' };
    }

    const { data: existingByUsername, error: usernameLookupError } = await supabase
      .from('UserAcc')
      .select('username')
      .ilike('username', baseCredential)
      .maybeSingle();

    if (usernameLookupError) throw usernameLookupError;
    if (existingByUsername) {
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
    const { data: insertedUser, error: insertError } = await supabase
      .from('UserAcc')
      .insert([
        {
          username: baseCredential,
          email,
          password: hashedPassword,
          role: 'Staff',
          status: 'Active',
          SettingID: newSetting?.SettingID ?? null,
        },
      ])
      .select('AccID')
      .single();

    if (insertError) {
      if (newSetting?.SettingID) {
        await supabase.from('UserSettings').delete().eq('SettingID', newSetting.SettingID);
      }
      throw insertError;
    }

    // 5. Email the credentials to the user (roll back DB records if sending fails)
    try {
      const transporter = getTransporter();
      const rawLoginUrl = process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000';
      const safeLoginUrl = escapeHtml(rawLoginUrl);
      const safeCredential = escapeHtml(baseCredential);

      await transporter.sendMail({
        from: `"Sproutly Admin" <${process.env.SMTP_USER}>`,
        to: email,
        subject: 'Your Sproutly Account Credentials',
        html: `
          <div style="font-family: sans-serif; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
            <h2 style="color: #1da055;">Welcome to Sproutly!</h2>
            <p>An administrator has created an account for you. Use the credentials below to sign in:</p>
            <div style="background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; margin: 20px 0;">
              <p style="margin: 0 0 8px 0;"><strong>Username:</strong> ${safeCredential}</p>
              <p style="margin: 0;"><strong>Temporary Password:</strong> ${safeCredential}</p>
            </div>
            <p style="margin: 24px 0;">
              <a href="${safeLoginUrl}" style="display:inline-block;padding:12px 24px;background-color:#1da055;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold;">Login to Sproutly</a>
            </p>
            <p style="color: #666; font-size: 13px;">For security, please change your password in your profile settings after logging in.</p>
          </div>
        `,
      });
    } catch (mailErr) {
      if (insertedUser?.AccID) {
        await supabase.from('UserAcc').delete().eq('AccID', insertedUser.AccID);
      }
      if (newSetting?.SettingID) {
        await supabase.from('UserSettings').delete().eq('SettingID', newSetting.SettingID);
      }
      throw mailErr;
    }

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
    const supabase = getSupabase();
    const cookieStore = await cookies();
    const currentUsername = cookieStore.get('sproutly_session')?.value?.trim();

    let didDemoteSelf = false;

    if (isAdminRole(newRole)) {
      const { data: targetUser } = await supabase
        .from('UserAcc')
        .select('username')
        .eq('AccID', accId)
        .maybeSingle();

      if (
        targetUser &&
        currentUsername &&
        targetUser.username.toLowerCase() !== currentUsername.toLowerCase()
      ) {
        const { error: demoteError } = await supabase
          .from('UserAcc')
          .update({ role: 'Staff' })
          .ilike('username', currentUsername);

        if (demoteError) throw demoteError;

        cookieStore.delete('sproutly_session');
        didDemoteSelf = true;
      }
    }

    const { error } = await supabase
      .from('UserAcc')
      .update({ role: newRole })
      .eq('AccID', accId);

    if (error) throw error;
    revalidatePath('/dashboard/user-roles');
    return { success: true, demoted: didDemoteSelf };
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
    const supabase = getSupabase();
    const { data: targetUser } = await supabase
      .from('UserAcc')
      .select('role, SettingID, status')
      .eq('AccID', accId)
      .maybeSingle();

    if (targetUser && isAdminRole(targetUser.role) && isDeactivatedStatus(newStatus)) {
      return { error: 'Administrator accounts cannot be deactivated.' };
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
        console.error('Error creating user settings on activation:', settingError);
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