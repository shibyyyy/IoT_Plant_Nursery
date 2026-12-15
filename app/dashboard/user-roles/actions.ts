// app/dashboard/user-roles/actions.ts
'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import {
  getSupabaseAdmin,
  isAdminRole,
  isDeactivatedStatus,
  requireAdmin,
  requireAuthenticatedUser,
} from '../rbac';

const ALLOWED_ROLES = new Set(['admin', 'administrator', 'staff']);
const ALLOWED_STATUSES = new Set(['active', 'deactivated', 'inactive']);

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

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

export async function updateLastSeenAction(_username?: string) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) return;

    const supabase = getSupabaseAdmin();
    await supabase
      .from('UserAcc')
      .update({ last_seen: new Date().toISOString() })
      .eq('AccID', auth.user.AccID);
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
    const auth = await requireAdmin();
    if (!auth.authorized) {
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
        error: auth.error,
      };
    }

    const supabase = getSupabaseAdmin();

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
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return { error: auth.error };
  }

  const email = rawEmail?.trim().toLowerCase();

  if (!email) {
    return { error: 'Please enter an email address.' };
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return { error: 'Please enter a valid email address.' };
  }

  const baseCredential = email.replace(/@gmail\.com$/i, '').split('@')[0].trim();

  if (!baseCredential) {
    return { error: 'Unable to generate username from the provided email.' };
  }

  try {
    const supabase = getSupabaseAdmin();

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

    const salt = bcrypt.genSaltSync(10);
    const hashedPassword = bcrypt.hashSync(baseCredential, salt);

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
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return { error: auth.error };
  }

  if (!accId) {
    return { error: 'Invalid account ID (undefined)' };
  }

  const normalizedRole = (newRole || '').trim().toLowerCase();
  if (!ALLOWED_ROLES.has(normalizedRole)) {
    return { error: 'Invalid role specified.' };
  }

  try {
    const supabase = getSupabaseAdmin();
    const cookieStore = await cookies();
    let didDemoteSelf = false;

    if (isAdminRole(newRole)) {
      const { data: targetUser } = await supabase
        .from('UserAcc')
        .select('AccID, username')
        .eq('AccID', accId)
        .maybeSingle();

      if (targetUser && targetUser.AccID !== auth.user.AccID) {
        const { error: demoteError } = await supabase
          .from('UserAcc')
          .update({ role: 'Staff' })
          .eq('AccID', auth.user.AccID);

        if (demoteError) throw demoteError;

        cookieStore.delete('sproutly_session');
        cookieStore.delete('sproutly_last_active');
        didDemoteSelf = true;
      }
    }

    const { error } = await supabase
      .from('UserAcc')
      .update({ role: newRole.trim() })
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
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return { error: auth.error };
  }

  if (!accId) {
    return { error: 'Invalid account ID (undefined)' };
  }

  const normalizedStatus = (newStatus || '').trim().toLowerCase();
  if (!ALLOWED_STATUSES.has(normalizedStatus)) {
    return { error: 'Invalid status specified.' };
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: targetUser } = await supabase
      .from('UserAcc')
      .select('role, SettingID, status')
      .eq('AccID', accId)
      .maybeSingle();

    if (targetUser && isAdminRole(targetUser.role) && isDeactivatedStatus(newStatus)) {
      return { error: 'Administrator accounts cannot be deactivated.' };
    }

    const updatePayload: any = { status: newStatus.trim() };

    if (normalizedStatus === 'active' && (!targetUser || !targetUser.SettingID)) {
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