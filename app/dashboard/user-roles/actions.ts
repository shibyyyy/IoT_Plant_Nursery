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
import {
  DEVICE_COOKIE_NAME,
  LEGACY_LAST_ACTIVE_COOKIE,
  SESSION_COOKIE_NAME,
  getCookieOptions,
  sanitizeImageUrl,
} from '../session';

const MAX_USERS_ROWS = 200;
const MAX_EMAIL_LENGTH = 254;
const ALLOWED_ROLES = new Set(['admin', 'administrator', 'staff']);
const ALLOWED_STATUSES = new Set(['active', 'deactivated', 'inactive']);
const BLOCKED_PROMOTION_STATUSES = new Set(['deactivated', 'inactive', 'pending', 'rejected', 'deleted']);
const EMAIL_REGEX = /^[^\s@<>"*%\\]+@[^\s@<>"*%\\]+\.[^\s@<>"*%\\]{2,}$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]+$/;

const escapeIlikePattern = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const parsePositiveAccId = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
  }
  return null;
};

const canonicalRole = (role: string) => (isAdminRole(role) ? 'Administrator' : 'Staff');
const canonicalStatus = (status: string) => (isDeactivatedStatus(status) ? 'Deactivated' : 'Active');

const getTrustedLoginUrl = () => {
  const configured =
    process.env.NEXT_PUBLIC_BASE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : '');

  if (configured) {
    const parsed = new URL(configured.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Invalid NEXT_PUBLIC_BASE_URL protocol.');
    }
    if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
      throw new Error('NEXT_PUBLIC_BASE_URL must use https:// in production.');
    }
    return parsed.origin;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('Missing NEXT_PUBLIC_BASE_URL or VERCEL_PROJECT_PRODUCTION_URL.');
  }

  return 'http://localhost:3000';
};

const getTransporter = () => {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    throw new Error('SMTP email service is not configured.');
  }
  const smtpPort = Number(process.env.SMTP_PORT) || 587;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: smtpPort,
    secure: smtpPort === 465,
    requireTLS: smtpPort !== 465,
    tls: {
      minVersion: 'TLSv1.2',
    },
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
        error: auth.error || 'Unauthorized.',
      };
    }

    const supabase = getSupabaseAdmin();

    const { data: users, error } = await supabase
      .from('UserAcc')
      .select('AccID, username, email, role, status, last_seen, profile')
      .order('username', { ascending: true })
      .limit(MAX_USERS_ROWS);

    if (error || !users) {
      throw error || new Error('Failed to fetch users');
    }

    const now = Date.now();
    let activeCount = 0;
    let onlineCount = 0;
    let adminCount = 0;
    let deactivatedCount = 0;

    const sanitizedUsers = users.map((u) => {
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

      return {
        ...u,
        profile: sanitizeImageUrl(u.profile),
      };
    });

    const q = typeof searchQuery === 'string' ? searchQuery.trim().toLowerCase() : '';
    const roleFilterStr = typeof roleFilter === 'string' ? roleFilter : 'All roles';
    const statusFilterStr = typeof statusFilter === 'string' ? statusFilter : 'All statuses';
    const roleFilterLower = roleFilterStr.toLowerCase();
    const statusFilterLower = statusFilterStr.toLowerCase();

    const filteredUsers = sanitizedUsers.filter((user) => {
      const matchesSearch =
        !q ||
        user.username?.toLowerCase().includes(q) ||
        user.email?.toLowerCase().includes(q);

      const matchesRole =
        roleFilterStr === 'All roles' ||
        (roleFilterLower === 'administrator' || roleFilterLower === 'admin'
          ? isAdminRole(user.role)
          : user.role?.toLowerCase() === roleFilterLower);

      const isUserDeactivated = isDeactivatedStatus(user.status);
      const matchesStatus =
        statusFilterStr === 'All statuses' ||
        (statusFilterLower === 'active' && !isUserDeactivated) ||
        (statusFilterLower === 'deactivated' && isUserDeactivated);

      return matchesSearch && matchesRole && matchesStatus;
    });

    return {
      success: true,
      users: filteredUsers,
      metrics: {
        totalAccounts: sanitizedUsers.length,
        activeCount,
        onlineCount,
        adminCount,
        deactivatedCount,
      },
    };
  } catch (err: any) {
    console.error('Error fetching users data:', err?.code || err?.message || 'Unknown error');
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
      error: 'Failed to load users data.',
    };
  }
}

export async function addUserAction(rawEmail: string) {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return { error: auth.error };
  }

  if (typeof rawEmail !== 'string') {
    return { error: 'Please enter a valid email address.' };
  }

  const email = rawEmail.trim().toLowerCase();

  if (!email) {
    return { error: 'Please enter an email address.' };
  }

  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(email)) {
    return { error: 'Please enter a valid email address.' };
  }

  const baseCredential = email.replace(/@gmail\.com$/i, '').split('@')[0].trim();

  if (!baseCredential) {
    return { error: 'Unable to generate username from the provided email.' };
  }

  if (
    baseCredential.length < 3 ||
    baseCredential.length > 20 ||
    !USERNAME_REGEX.test(baseCredential)
  ) {
    return {
      error:
        'Generated username must be 3-20 characters and contain only letters, numbers, dots, underscores, or hyphens.',
    };
  }

  try {
    const supabase = getSupabaseAdmin();

    const { data: emailMatches, error: emailLookupError } = await supabase
      .from('UserAcc')
      .select('email')
      .ilike('email', escapeIlikePattern(email))
      .limit(10);

    if (emailLookupError) throw emailLookupError;
    const existingByEmail = Array.isArray(emailMatches)
      ? emailMatches.some((row) => typeof row.email === 'string' && row.email.toLowerCase() === email)
      : false;
    if (existingByEmail) {
      return { error: 'This email address is already registered.' };
    }

    const { data: usernameMatches, error: usernameLookupError } = await supabase
      .from('UserAcc')
      .select('username')
      .ilike('username', escapeIlikePattern(baseCredential))
      .limit(10);

    if (usernameLookupError) throw usernameLookupError;
    const existingByUsername = Array.isArray(usernameMatches)
      ? usernameMatches.some(
          (row) =>
            typeof row.username === 'string' &&
            row.username.toLowerCase() === baseCredential.toLowerCase()
        )
      : false;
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

    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(baseCredential, salt);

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
      const rawLoginUrl = getTrustedLoginUrl();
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

    await supabase.from('Audit').insert([
      {
        desc: `Admin created Staff account '${baseCredential}' (${email})`,
        AccID: auth.user.AccID,
        created_at: new Date().toISOString(),
      },
    ]);

    revalidatePath('/dashboard/user-roles');
    return {
      success: true,
      message: `Account created and credentials sent to ${email}.`,
    };
  } catch (err: any) {
    console.error('Error adding user:', err?.code || err?.message || 'Unknown error');
    return { error: 'Failed to create user account.' };
  }
}

export async function updateUserRoleAction(accId: any, newRole: string) {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return { error: auth.error };
  }

  const parsedAccId = parsePositiveAccId(accId);
  if (!parsedAccId) {
    return { error: 'Invalid account ID.' };
  }

  if (typeof newRole !== 'string') {
    return { error: 'Invalid role specified.' };
  }

  const normalizedRole = newRole.trim().toLowerCase();
  if (!ALLOWED_ROLES.has(normalizedRole)) {
    return { error: 'Invalid role specified.' };
  }

  const targetRole = canonicalRole(normalizedRole);

  try {
    const supabase = getSupabaseAdmin();
    const cookieStore = await cookies();
    let didDemoteSelf = false;

    const { data: targetUser, error: lookupError } = await supabase
      .from('UserAcc')
      .select('AccID, username, role, status')
      .eq('AccID', parsedAccId)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (!targetUser) {
      return { error: 'Target account not found.' };
    }

    const targetStatusLower =
      typeof targetUser.status === 'string' && targetUser.status.trim()
        ? targetUser.status.trim().toLowerCase()
        : 'active';

    if (isAdminRole(targetRole) && BLOCKED_PROMOTION_STATUSES.has(targetStatusLower)) {
      return { error: 'Only active accounts can be promoted to Administrator.' };
    }

    if (!isAdminRole(targetRole) && isAdminRole(targetUser.role)) {
      return { error: 'Administrator accounts cannot be demoted directly.' };
    }

    if (isAdminRole(targetRole) && targetUser.AccID !== auth.user.AccID) {
      // Promote target FIRST so a failed update never leaves zero administrators
      const { error: promoteError } = await supabase
        .from('UserAcc')
        .update({ role: targetRole })
        .eq('AccID', targetUser.AccID);

      if (promoteError) throw promoteError;

      const { error: demoteError } = await supabase
        .from('UserAcc')
        .update({ role: 'Staff', last_seen: null })
        .eq('AccID', auth.user.AccID);

      if (demoteError) {
        // Attempt rollback if demotion fails
        await supabase
          .from('UserAcc')
          .update({ role: targetUser.role || 'Staff' })
          .eq('AccID', targetUser.AccID);
        throw demoteError;
      }

      await supabase.from('Audit').insert([
        {
          desc: `Admin transferred Administrator role to '${targetUser.username}' and was demoted to Staff`,
          AccID: auth.user.AccID,
          created_at: new Date().toISOString(),
        },
      ]);

      const expiredOpts = getCookieOptions(0);
      cookieStore.set({ name: SESSION_COOKIE_NAME, value: '', ...expiredOpts });
      cookieStore.set({ name: LEGACY_LAST_ACTIVE_COOKIE, value: '', ...expiredOpts });
      cookieStore.set({ name: DEVICE_COOKIE_NAME, value: '', ...expiredOpts });
      didDemoteSelf = true;
    } else {
      const { error } = await supabase
        .from('UserAcc')
        .update({ role: targetRole })
        .eq('AccID', targetUser.AccID);

      if (error) throw error;

      await supabase.from('Audit').insert([
        {
          desc: `Admin updated role for '${targetUser.username}' to '${targetRole}'`,
          AccID: auth.user.AccID,
          created_at: new Date().toISOString(),
        },
      ]);
    }

    revalidatePath('/dashboard/user-roles');
    return { success: true, demoted: didDemoteSelf };
  } catch (err: any) {
    console.error('Error updating role:', err?.code || err?.message || 'Unknown error');
    return { error: 'Failed to update user role.' };
  }
}

export async function updateUserStatusAction(accId: any, newStatus: string) {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return { error: auth.error };
  }

  const parsedAccId = parsePositiveAccId(accId);
  if (!parsedAccId) {
    return { error: 'Invalid account ID.' };
  }

  if (typeof newStatus !== 'string') {
    return { error: 'Invalid status specified.' };
  }

  const normalizedStatus = newStatus.trim().toLowerCase();
  if (!ALLOWED_STATUSES.has(normalizedStatus)) {
    return { error: 'Invalid status specified.' };
  }

  const targetStatus = canonicalStatus(normalizedStatus);

  try {
    const supabase = getSupabaseAdmin();
    const { data: targetUser, error: lookupError } = await supabase
      .from('UserAcc')
      .select('AccID, username, role, SettingID, status')
      .eq('AccID', parsedAccId)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (!targetUser) {
      return { error: 'Target account not found.' };
    }

    if (isAdminRole(targetUser.role) && isDeactivatedStatus(targetStatus)) {
      return { error: 'Administrator accounts cannot be deactivated.' };
    }

    const currentStatusLower =
      typeof targetUser.status === 'string' && targetUser.status.trim()
        ? targetUser.status.trim().toLowerCase()
        : 'active';

    if (
      targetStatus === 'Active' &&
      ['pending', 'rejected', 'deleted'].includes(currentStatusLower)
    ) {
      return { error: 'This account status cannot be changed here.' };
    }

    const updatePayload: Record<string, any> = { status: targetStatus };
    if (isDeactivatedStatus(targetStatus)) {
      updatePayload.last_seen = null;
    }

    if (targetStatus === 'Active' && !targetUser.SettingID) {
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
        console.error(
          'Error creating user settings on activation:',
          settingError.code || settingError.message
        );
      } else if (newSetting) {
        updatePayload.SettingID = newSetting.SettingID;
      }
    }

    const { error } = await supabase
      .from('UserAcc')
      .update(updatePayload)
      .eq('AccID', targetUser.AccID);

    if (error) throw error;

    await supabase.from('Audit').insert([
      {
        desc: `Admin changed account status for '${targetUser.username}' to '${targetStatus}'`,
        AccID: auth.user.AccID,
        created_at: new Date().toISOString(),
      },
    ]);

    revalidatePath('/dashboard/user-roles');
    return { success: true };
  } catch (err: any) {
    console.error('Error updating status:', err?.code || err?.message || 'Unknown error');
    return { error: 'Failed to update account status.' };
  }
}