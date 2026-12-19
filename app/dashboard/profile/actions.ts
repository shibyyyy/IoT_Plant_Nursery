// app/dashboard/profile/actions.ts
'use server';

import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { getSupabaseAdmin } from '../rbac';
import {
  DEVICE_COOKIE_NAME,
  LEGACY_LAST_ACTIVE_COOKIE,
  SESSION_COOKIE_NAME,
  SESSION_IDLE_TIMEOUT_SECONDS,
  createSessionToken,
  decodeVerifiedSessionIgnoringExpiry,
  getCookieOptions,
  sanitizeImageUrl,
  verifySessionToken,
} from '../session';

const smtpPort = Number(process.env.SMTP_PORT) || 587;
const transporter = nodemailer.createTransport({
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

const EMAIL_REGEX = /^[^\s@<>"*%\\]+@[^\s@<>"*%\\]+\.[a-zA-Z]{2,}$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]+$/;
const OTP_CODE_REGEX = /^\d{6}$/;
const BCRYPT_PREFIX_REGEX = /^\$2[aby]\$/;
const DATA_IMAGE_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_DATA_URL_LENGTH = 1_500_000;
const MAX_EMAIL_LENGTH = 254;
const MAX_OTP_ATTEMPTS = 5;
const OTP_EXPIRY_MS = 60 * 1000; // 1 minute
const OTP_RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
const BLOCKED_STATUSES = ['deactivated', 'inactive', 'pending', 'rejected', 'deleted'];

type OtpSendResult =
  | {
      success: true;
      expiresInSeconds: number;
      cooldownSeconds: number;
      error?: undefined;
      retryAfterSeconds?: undefined;
    }
  | {
      success?: false;
      error: string;
      retryAfterSeconds?: number;
      expiresInSeconds?: undefined;
      cooldownSeconds?: undefined;
    };

function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isAccountBlocked(status: unknown): boolean {
  const normalized =
    typeof status === 'string' && status.trim() ? status.trim().toLowerCase() : 'active';
  return BLOCKED_STATUSES.includes(normalized);
}

async function getAuthenticatedSession() {
  const cookieStore = await cookies();
  const session = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  return { cookieStore, session };
}

function hashOtpPayload(payload: string): string {
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function packOtpToken(hash: string, attemptsRemaining = MAX_OTP_ATTEMPTS): string {
  return `${hash}:${attemptsRemaining}`;
}

function unpackOtpToken(rawToken: string): { hash: string; attemptsRemaining: number } {
  const [hash, attemptsStr] = rawToken.split(':');
  const parsedAttempts = attemptsStr !== undefined ? Number(attemptsStr) : MAX_OTP_ATTEMPTS;
  return {
    hash: hash || '',
    attemptsRemaining: Number.isFinite(parsedAttempts) ? parsedAttempts : MAX_OTP_ATTEMPTS,
  };
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function getResendCooldownSeconds(resetTokenExpiry: string | null | undefined): number {
  if (!resetTokenExpiry) return 0;
  const expiryMs = new Date(resetTokenExpiry).getTime();
  if (!Number.isFinite(expiryMs)) return 0;

  // Derive when the current OTP was issued from the 1-minute expiry (no extra DB column needed)
  const issuedAtMs = expiryMs - OTP_EXPIRY_MS;
  const elapsedMs = Date.now() - issuedAtMs;

  if (elapsedMs >= 0 && elapsedMs < OTP_RESEND_COOLDOWN_MS) {
    return Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000);
  }
  return 0;
}

export async function fetchProfileDataAction() {
  try {
    const { session } = await getAuthenticatedSession();

    if (!session) {
      return { error: 'Not authenticated' };
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('UserAcc')
      .select('username, email, profile, role, status')
      .eq('AccID', session.accId)
      .maybeSingle();

    if (error || !data) {
      return { error: 'Failed to load profile data.' };
    }

    if (isAccountBlocked(data.status)) {
      return { error: 'Not authenticated' };
    }

    return {
      data: {
        username: data.username,
        email: data.email,
        profile: sanitizeImageUrl(data.profile),
        role: data.role,
      },
    };
  } catch {
    return { error: 'An unexpected error occurred.' };
  }
}

export async function checkUsernameExistsAction(username: string) {
  try {
    const { session } = await getAuthenticatedSession();
    if (!session || typeof username !== 'string') {
      return { exists: false };
    }

    const trimmed = username.trim();
    if (!trimmed || trimmed.length > 20 || !USERNAME_REGEX.test(trimmed)) {
      return { exists: false };
    }

    const supabase = getSupabaseAdmin();
    const { data } = await supabase
      .from('UserAcc')
      .select('AccID, username')
      .ilike('username', escapeIlikePattern(trimmed))
      .limit(10);

    const exists = Array.isArray(data)
      ? data.some(
          (row) =>
            row.AccID !== session.accId &&
            typeof row.username === 'string' &&
            row.username.toLowerCase() === trimmed.toLowerCase()
        )
      : false;

    return { exists };
  } catch {
    return { exists: false };
  }
}

export async function checkEmailExistsAction(email: string) {
  try {
    const { session } = await getAuthenticatedSession();
    if (!session || typeof email !== 'string') {
      return { exists: false };
    }

    const trimmed = email.trim();
    if (!trimmed || trimmed.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(trimmed)) {
      return { exists: false };
    }

    const supabase = getSupabaseAdmin();
    const { data } = await supabase
      .from('UserAcc')
      .select('AccID, email')
      .ilike('email', escapeIlikePattern(trimmed))
      .limit(10);

    const exists = Array.isArray(data)
      ? data.some(
          (row) =>
            row.AccID !== session.accId &&
            typeof row.email === 'string' &&
            row.email.toLowerCase() === trimmed.toLowerCase()
        )
      : false;

    return { exists };
  } catch {
    return { exists: false };
  }
}

// Dedicated action when ONLY the username is changed
export async function updateUsernameAction(newUsername: string) {
  try {
    const { cookieStore, session } = await getAuthenticatedSession();

    if (!session) {
      return { error: 'Not authenticated' };
    }

    if (typeof newUsername !== 'string') {
      return { error: 'Invalid username.' };
    }

    const trimmedUsername = newUsername.trim();

    if (trimmedUsername.length < 3 || trimmedUsername.length > 20) {
      return { error: 'Username must be between 3 and 20 characters.' };
    }

    if (!USERNAME_REGEX.test(trimmedUsername)) {
      return {
        error: 'Username can only contain letters, numbers, dots, underscores, and hyphens.',
      };
    }

    const supabase = getSupabaseAdmin();

    const { data: currentUser } = await supabase
      .from('UserAcc')
      .select('AccID, username, status')
      .eq('AccID', session.accId)
      .maybeSingle();

    if (!currentUser) return { error: 'User not found.' };
    if (isAccountBlocked(currentUser.status)) return { error: 'Not authenticated' };

    if (trimmedUsername === currentUser.username) {
      return { success: true };
    }

    if (trimmedUsername.toLowerCase() !== currentUser.username.toLowerCase()) {
      const { data: matches } = await supabase
        .from('UserAcc')
        .select('AccID, username')
        .ilike('username', escapeIlikePattern(trimmedUsername))
        .limit(10);

      const existingUser = Array.isArray(matches)
        ? matches.some(
            (row) =>
              row.AccID !== currentUser.AccID &&
              typeof row.username === 'string' &&
              row.username.toLowerCase() === trimmedUsername.toLowerCase()
          )
        : false;

      if (existingUser) {
        return { error: 'Username is already taken.' };
      }
    }

    const { error } = await supabase
      .from('UserAcc')
      .update({ username: trimmedUsername })
      .eq('AccID', currentUser.AccID);

    if (error) {
      return { error: 'Failed to update username in database.' };
    }

    const nowIso = new Date().toISOString();

    await supabase.from('Audit').insert([
      {
        desc: `User '${currentUser.username}' changed their username to '${trimmedUsername}'`,
        AccID: currentUser.AccID,
        created_at: nowIso,
      },
    ]);

    await supabase.from('Notification').insert([
      {
        desc: 'Username updated successfully',
        AccID: currentUser.AccID,
        created_at: nowIso,
        isRead: false,
      },
    ]);

    cookieStore.set({
      name: SESSION_COOKIE_NAME,
      value: createSessionToken({
        accId: currentUser.AccID,
        username: trimmedUsername,
      }),
      ...getCookieOptions(SESSION_IDLE_TIMEOUT_SECONDS),
    });

    return { success: true };
  } catch {
    return { error: 'An unexpected error occurred.' };
  }
}

// Step 1 for Email Change (supports email-only or simultaneous username + email change)
export async function sendEmailChangeCodeAction(
  newEmail: string,
  newUsername?: string
): Promise<OtpSendResult> {
  try {
    const { session } = await getAuthenticatedSession();

    if (!session) {
      return { error: 'Not authenticated' };
    }

    if (typeof newEmail !== 'string' || (newUsername !== undefined && typeof newUsername !== 'string')) {
      return { error: 'Invalid input.' };
    }

    const trimmedNewEmail = newEmail.trim();
    const trimmedUsername = newUsername !== undefined ? newUsername.trim() : undefined;

    if (trimmedNewEmail.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(trimmedNewEmail)) {
      return { error: 'Please enter a valid email address (e.g., name@example.com).' };
    }

    if (trimmedUsername !== undefined) {
      if (trimmedUsername.length < 3 || trimmedUsername.length > 20) {
        return { error: 'Username must be between 3 and 20 characters.' };
      }
      if (!USERNAME_REGEX.test(trimmedUsername)) {
        return {
          error: 'Username can only contain letters, numbers, dots, underscores, and hyphens.',
        };
      }
    }

    const supabase = getSupabaseAdmin();
    const { data: currentUser, error: userError } = await supabase
      .from('UserAcc')
      .select('AccID, username, email, status, reset_token_expiry')
      .eq('AccID', session.accId)
      .maybeSingle();

    if (userError || !currentUser) {
      return { error: 'User account not found.' };
    }

    if (isAccountBlocked(currentUser.status)) {
      return { error: 'Not authenticated' };
    }

    if (!currentUser.email) {
      return { error: 'No current email address is associated with your account.' };
    }

    if (currentUser.email.trim().toLowerCase() === trimmedNewEmail.toLowerCase()) {
      return { error: 'The new email is the same as your current email.' };
    }

    const retryAfterSeconds = getResendCooldownSeconds(currentUser.reset_token_expiry);
    if (retryAfterSeconds > 0) {
      return {
        error: `Please wait ${retryAfterSeconds} second${
          retryAfterSeconds === 1 ? '' : 's'
        } before requesting a new verification code.`,
        retryAfterSeconds,
      };
    }

    // Validate new username uniqueness if it is also being changed
    if (
      trimmedUsername &&
      trimmedUsername.toLowerCase() !== currentUser.username.toLowerCase()
    ) {
      const { data: usernameMatches } = await supabase
        .from('UserAcc')
        .select('AccID, username')
        .ilike('username', escapeIlikePattern(trimmedUsername))
        .limit(10);

      const existingUsername = Array.isArray(usernameMatches)
        ? usernameMatches.some(
            (row) =>
              row.AccID !== currentUser.AccID &&
              typeof row.username === 'string' &&
              row.username.toLowerCase() === trimmedUsername.toLowerCase()
          )
        : false;

      if (existingUsername) {
        return { error: 'Username is already taken.' };
      }
    }

    // Validate new email uniqueness
    const { data: emailMatches } = await supabase
      .from('UserAcc')
      .select('AccID, email')
      .ilike('email', escapeIlikePattern(trimmedNewEmail))
      .limit(10);

    const existingEmail = Array.isArray(emailMatches)
      ? emailMatches.some(
          (row) =>
            row.AccID !== currentUser.AccID &&
            typeof row.email === 'string' &&
            row.email.toLowerCase() === trimmedNewEmail.toLowerCase()
        )
      : false;

    if (existingEmail) {
      return { error: 'This email address is already registered to another account.' };
    }

    const normalizedTargetUsername =
      trimmedUsername && trimmedUsername !== currentUser.username ? trimmedUsername : '';

    const code = crypto.randomInt(100000, 1000000).toString();
    const boundHash = hashOtpPayload(
      `email-change:${currentUser.AccID}:${trimmedNewEmail.toLowerCase()}:${normalizedTargetUsername}:${code}`
    );
    const expiry = new Date(Date.now() + OTP_EXPIRY_MS).toISOString();

    const { error: updateError } = await supabase
      .from('UserAcc')
      .update({
        reset_token: packOtpToken(boundHash, MAX_OTP_ATTEMPTS),
        reset_token_expiry: expiry,
      })
      .eq('AccID', currentUser.AccID);

    if (updateError) {
      return { error: 'Failed to generate verification code.' };
    }

    try {
      await transporter.sendMail({
        from: `"Sproutly Security" <${process.env.SMTP_USER}>`,
        to: currentUser.email,
        subject: 'Verify Your Sproutly Email Change',
        html: `
          <div style="font-family: sans-serif; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
            <h2 style="color: #1da055;">Email Change Verification</h2>
            <p>We received a request to change your Sproutly account email address to <strong>${escapeHtml(trimmedNewEmail)}</strong>.</p>
            <p>Enter the verification code below to approve this change:</p>
            <div style="background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 18px; margin: 24px 0; text-align: center;">
              <span style="font-family: monospace; font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #111827;">${code}</span>
            </div>
            <p style="color: #666; font-size: 13px;">This code will expire in 1 minute. If you did not request this change, please ignore this email and secure your account.</p>
          </div>
        `,
      });
    } catch (mailErr) {
      await supabase
        .from('UserAcc')
        .update({ reset_token: null, reset_token_expiry: null })
        .eq('AccID', currentUser.AccID);
      throw mailErr;
    }

    return {
      success: true,
      expiresInSeconds: OTP_EXPIRY_MS / 1000,
      cooldownSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
    };
  } catch (err) {
    console.error('Error sending email change verification code:', err);
    return { error: 'Failed to send verification code to your current email.' };
  }
}

// Step 2 for Email Change: Verify OTP and commit email (plus username if also changed)
export async function verifyEmailChangeAction(
  verificationCode: string,
  newEmail: string,
  newUsername?: string
) {
  try {
    const { cookieStore, session } = await getAuthenticatedSession();

    if (!session) {
      return { error: 'Not authenticated' };
    }

    if (
      typeof verificationCode !== 'string' ||
      typeof newEmail !== 'string' ||
      (newUsername !== undefined && typeof newUsername !== 'string')
    ) {
      return { error: 'Invalid input.' };
    }

    const trimmedCode = verificationCode.trim();
    const trimmedNewEmail = newEmail.trim();
    const trimmedUsername = newUsername !== undefined ? newUsername.trim() : undefined;

    if (!OTP_CODE_REGEX.test(trimmedCode)) {
      return { error: 'Please enter the 6-digit verification code.' };
    }

    if (trimmedNewEmail.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(trimmedNewEmail)) {
      return { error: 'Please enter a valid email address (e.g., name@example.com).' };
    }

    if (trimmedUsername !== undefined) {
      if (trimmedUsername.length < 3 || trimmedUsername.length > 20) {
        return { error: 'Username must be between 3 and 20 characters.' };
      }
      if (!USERNAME_REGEX.test(trimmedUsername)) {
        return {
          error: 'Username can only contain letters, numbers, dots, underscores, and hyphens.',
        };
      }
    }

    const supabase = getSupabaseAdmin();
    const { data: currentUser, error: userError } = await supabase
      .from('UserAcc')
      .select('AccID, username, email, status, reset_token, reset_token_expiry')
      .eq('AccID', session.accId)
      .maybeSingle();

    if (userError || !currentUser) {
      return { error: 'User account not found.' };
    }

    if (isAccountBlocked(currentUser.status)) {
      return { error: 'Not authenticated' };
    }

    if (
      !currentUser.reset_token ||
      !currentUser.reset_token_expiry ||
      new Date(currentUser.reset_token_expiry).getTime() < Date.now()
    ) {
      return { error: 'Verification code has expired. Please request a new one.' };
    }

    const { hash: storedHash, attemptsRemaining } = unpackOtpToken(currentUser.reset_token);

    if (attemptsRemaining <= 0) {
      await supabase
        .from('UserAcc')
        .update({ reset_token: null, reset_token_expiry: null })
        .eq('AccID', currentUser.AccID)
        .eq('reset_token', currentUser.reset_token);
      return { error: 'Too many failed attempts. Please request a new verification code.' };
    }

    const isUsernameChanged = Boolean(trimmedUsername && trimmedUsername !== currentUser.username);
    const normalizedTargetUsername = isUsernameChanged && trimmedUsername ? trimmedUsername : '';

    const expectedHash = hashOtpPayload(
      `email-change:${currentUser.AccID}:${trimmedNewEmail.toLowerCase()}:${normalizedTargetUsername}:${trimmedCode}`
    );

    if (!timingSafeHexEqual(expectedHash, storedHash)) {
      const nextAttempts = attemptsRemaining - 1;
      if (nextAttempts <= 0) {
        await supabase
          .from('UserAcc')
          .update({ reset_token: null, reset_token_expiry: null })
          .eq('AccID', currentUser.AccID)
          .eq('reset_token', currentUser.reset_token);
        return {
          error: 'Too many failed attempts. This code has been invalidated—please request a new one.',
        };
      }

      await supabase
        .from('UserAcc')
        .update({ reset_token: packOtpToken(storedHash, nextAttempts) })
        .eq('AccID', currentUser.AccID)
        .eq('reset_token', currentUser.reset_token);

      return {
        error: `Invalid verification code. ${nextAttempts} attempt${
          nextAttempts === 1 ? '' : 's'
        } remaining.`,
      };
    }

    if (
      isUsernameChanged &&
      trimmedUsername &&
      trimmedUsername.toLowerCase() !== currentUser.username.toLowerCase()
    ) {
      const { data: usernameMatches } = await supabase
        .from('UserAcc')
        .select('AccID, username')
        .ilike('username', escapeIlikePattern(trimmedUsername))
        .limit(10);

      const existingUsername = Array.isArray(usernameMatches)
        ? usernameMatches.some(
            (row) =>
              row.AccID !== currentUser.AccID &&
              typeof row.username === 'string' &&
              row.username.toLowerCase() === trimmedUsername.toLowerCase()
          )
        : false;

      if (existingUsername) {
        return { error: 'Username is already taken.' };
      }
    }

    const { data: emailMatches } = await supabase
      .from('UserAcc')
      .select('AccID, email')
      .ilike('email', escapeIlikePattern(trimmedNewEmail))
      .limit(10);

    const existingEmail = Array.isArray(emailMatches)
      ? emailMatches.some(
          (row) =>
            row.AccID !== currentUser.AccID &&
            typeof row.email === 'string' &&
            row.email.toLowerCase() === trimmedNewEmail.toLowerCase()
        )
      : false;

    if (existingEmail) {
      return { error: 'This email address is already registered to another account.' };
    }

    const updatePayload: Record<string, any> = {
      email: trimmedNewEmail,
      reset_token: null,
      reset_token_expiry: null,
    };

    if (isUsernameChanged && trimmedUsername) {
      updatePayload.username = trimmedUsername;
    }

    const { data: updatedUser, error: updateError } = await supabase
      .from('UserAcc')
      .update(updatePayload)
      .eq('AccID', currentUser.AccID)
      .eq('reset_token', currentUser.reset_token)
      .select('AccID')
      .maybeSingle();

    if (updateError) {
      return { error: 'Failed to update profile in database.' };
    }
    if (!updatedUser) {
      return { error: 'Verification code is no longer valid. Please request a new one.' };
    }

    const nowIso = new Date().toISOString();
    const auditDesc =
      isUsernameChanged && trimmedUsername
        ? `User '${currentUser.username}' updated their username to '${trimmedUsername}' and verified email change to '${trimmedNewEmail}'`
        : `User '${currentUser.username}' verified and updated their email to '${trimmedNewEmail}'`;

    await supabase.from('Audit').insert([
      {
        desc: auditDesc,
        AccID: currentUser.AccID,
        created_at: nowIso,
      },
    ]);

    await supabase.from('Notification').insert([
      {
        desc: isUsernameChanged ? 'Email and username updated successfully' : 'Email updated successfully',
        AccID: currentUser.AccID,
        created_at: nowIso,
        isRead: false,
      },
    ]);

    if (isUsernameChanged && trimmedUsername) {
      cookieStore.set({
        name: SESSION_COOKIE_NAME,
        value: createSessionToken({
          accId: currentUser.AccID,
          username: trimmedUsername,
        }),
        ...getCookieOptions(SESSION_IDLE_TIMEOUT_SECONDS),
      });
    }

    return { success: true };
  } catch {
    return { error: 'An unexpected error occurred while verifying your email change.' };
  }
}

export async function updateAvatarAction(profileUrl: string) {
  try {
    const { session } = await getAuthenticatedSession();

    if (!session) return { error: 'Not authenticated' };

    if (
      typeof profileUrl !== 'string' ||
      profileUrl.length > MAX_AVATAR_DATA_URL_LENGTH ||
      !DATA_IMAGE_REGEX.test(profileUrl)
    ) {
      return { error: 'Invalid or oversized image format. Please upload a valid JPEG, PNG, or WebP image.' };
    }

    const supabase = getSupabaseAdmin();
    const { data: currentUser } = await supabase
      .from('UserAcc')
      .select('AccID, username, status')
      .eq('AccID', session.accId)
      .maybeSingle();

    if (!currentUser) return { error: 'User not found.' };
    if (isAccountBlocked(currentUser.status)) return { error: 'Not authenticated' };

    const { error } = await supabase
      .from('UserAcc')
      .update({ profile: profileUrl })
      .eq('AccID', currentUser.AccID);

    if (error) return { error: 'Failed to update profile picture.' };

    const nowIso = new Date().toISOString();

    await supabase.from('Audit').insert([
      {
        desc: `User '${currentUser.username}' updated their profile picture`,
        AccID: currentUser.AccID,
        created_at: nowIso,
      },
    ]);

    await supabase.from('Notification').insert([
      {
        desc: 'Profile picture updated successfully',
        AccID: currentUser.AccID,
        created_at: nowIso,
        isRead: false,
      },
    ]);

    return { success: true };
  } catch {
    return { error: 'An unexpected error occurred.' };
  }
}

export async function removeAvatarAction() {
  try {
    const { session } = await getAuthenticatedSession();

    if (!session) return { error: 'Not authenticated' };

    const supabase = getSupabaseAdmin();
    const { data: currentUser } = await supabase
      .from('UserAcc')
      .select('AccID, username, status')
      .eq('AccID', session.accId)
      .maybeSingle();

    if (!currentUser) return { error: 'User not found.' };
    if (isAccountBlocked(currentUser.status)) return { error: 'Not authenticated' };

    const { error } = await supabase
      .from('UserAcc')
      .update({ profile: null })
      .eq('AccID', currentUser.AccID);

    if (error) return { error: 'Failed to remove profile picture.' };

    const nowIso = new Date().toISOString();

    await supabase.from('Audit').insert([
      {
        desc: `User '${currentUser.username}' removed their profile picture`,
        AccID: currentUser.AccID,
        created_at: nowIso,
      },
    ]);

    await supabase.from('Notification').insert([
      {
        desc: 'Profile picture removed',
        AccID: currentUser.AccID,
        created_at: nowIso,
        isRead: false,
      },
    ]);

    return { success: true };
  } catch {
    return { error: 'An unexpected error occurred.' };
  }
}

export async function sendPasswordVerificationCodeAction(
  inputEmail: string
): Promise<OtpSendResult> {
  try {
    const { session } = await getAuthenticatedSession();

    if (!session) {
      return { error: 'Not authenticated' };
    }

    if (typeof inputEmail !== 'string') {
      return { error: 'Please enter your email address.' };
    }

    const trimmedEmail = inputEmail.trim().toLowerCase();
    if (!trimmedEmail) {
      return { error: 'Please enter your email address.' };
    }

    const supabase = getSupabaseAdmin();
    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, email, status, reset_token_expiry')
      .eq('AccID', session.accId)
      .maybeSingle();

    if (error || !user) {
      return { error: 'User account not found.' };
    }

    if (isAccountBlocked(user.status)) {
      return { error: 'Not authenticated' };
    }

    if ((user.email || '').trim().toLowerCase() !== trimmedEmail) {
      return { error: 'The email entered does not match your logged-in account.' };
    }

    const retryAfterSeconds = getResendCooldownSeconds(user.reset_token_expiry);
    if (retryAfterSeconds > 0) {
      return {
        error: `Please wait ${retryAfterSeconds} second${
          retryAfterSeconds === 1 ? '' : 's'
        } before requesting a new verification code.`,
        retryAfterSeconds,
      };
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    const boundHash = hashOtpPayload(`password-reset:${user.AccID}:${code}`);
    const expiry = new Date(Date.now() + OTP_EXPIRY_MS).toISOString();

    const { error: updateError } = await supabase
      .from('UserAcc')
      .update({
        reset_token: packOtpToken(boundHash, MAX_OTP_ATTEMPTS),
        reset_token_expiry: expiry,
      })
      .eq('AccID', user.AccID);

    if (updateError) {
      return { error: 'Failed to generate verification code.' };
    }

    try {
      await transporter.sendMail({
        from: `"Sproutly Security" <${process.env.SMTP_USER}>`,
        to: user.email,
        subject: 'Your Sproutly Password Change Verification Code',
        html: `
          <div style="font-family: sans-serif; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
            <h2 style="color: #1da055;">Password Change Verification</h2>
            <p>Use the verification code below to confirm your identity and change your Sproutly password:</p>
            <div style="background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 18px; margin: 24px 0; text-align: center;">
              <span style="font-family: monospace; font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #111827;">${code}</span>
            </div>
            <p style="color: #666; font-size: 13px;">This code will expire in 1 minute. If you did not initiate this request, you can ignore this email.</p>
          </div>
        `,
      });
    } catch (mailErr) {
      await supabase
        .from('UserAcc')
        .update({ reset_token: null, reset_token_expiry: null })
        .eq('AccID', user.AccID);
      throw mailErr;
    }

    return {
      success: true,
      expiresInSeconds: OTP_EXPIRY_MS / 1000,
      cooldownSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
    };
  } catch (err) {
    console.error('Error sending verification code:', err);
    return { error: 'Failed to send verification email. Please try again.' };
  }
}

export async function verifyPasswordCodeAction(code: string) {
  try {
    const { session } = await getAuthenticatedSession();

    if (!session) {
      return { error: 'Not authenticated' };
    }

    if (typeof code !== 'string') {
      return { error: 'Please enter the 6-digit verification code.' };
    }

    const trimmedCode = code.trim();
    if (!OTP_CODE_REGEX.test(trimmedCode)) {
      return { error: 'Please enter the 6-digit verification code.' };
    }

    const supabase = getSupabaseAdmin();
    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, status, reset_token, reset_token_expiry')
      .eq('AccID', session.accId)
      .maybeSingle();

    if (error || !user || !user.reset_token || !user.reset_token_expiry) {
      return { error: 'No active verification code found. Please request a new one.' };
    }

    if (isAccountBlocked(user.status)) {
      return { error: 'Not authenticated' };
    }

    if (new Date(user.reset_token_expiry).getTime() < Date.now()) {
      return { error: 'Verification code has expired. Please request a new one.' };
    }

    const { hash: storedHash, attemptsRemaining } = unpackOtpToken(user.reset_token);

    if (attemptsRemaining <= 0) {
      await supabase
        .from('UserAcc')
        .update({ reset_token: null, reset_token_expiry: null })
        .eq('AccID', user.AccID)
        .eq('reset_token', user.reset_token);
      return { error: 'Too many failed attempts. Please request a new verification code.' };
    }

    const expectedHash = hashOtpPayload(`password-reset:${user.AccID}:${trimmedCode}`);

    if (!timingSafeHexEqual(expectedHash, storedHash)) {
      const nextAttempts = attemptsRemaining - 1;
      if (nextAttempts <= 0) {
        await supabase
          .from('UserAcc')
          .update({ reset_token: null, reset_token_expiry: null })
          .eq('AccID', user.AccID)
          .eq('reset_token', user.reset_token);
        return {
          error: 'Too many failed attempts. This code has been invalidated—please request a new one.',
        };
      }

      await supabase
        .from('UserAcc')
        .update({ reset_token: packOtpToken(storedHash, nextAttempts) })
        .eq('AccID', user.AccID)
        .eq('reset_token', user.reset_token);

      return {
        error: `Invalid verification code. ${nextAttempts} attempt${
          nextAttempts === 1 ? '' : 's'
        } remaining.`,
      };
    }

    return { success: true };
  } catch {
    return { error: 'An unexpected error occurred while verifying the code.' };
  }
}

export async function changePasswordAction(verificationCode: string, newPass: string) {
  try {
    const { session } = await getAuthenticatedSession();

    if (!session) {
      return { error: 'Not authenticated' };
    }

    if (typeof verificationCode !== 'string' || typeof newPass !== 'string') {
      return { error: 'Invalid input.' };
    }

    const trimmedCode = verificationCode.trim();
    if (!OTP_CODE_REGEX.test(trimmedCode)) {
      return { error: 'Invalid verification code.' };
    }

    const passwordRegex = /^[a-zA-Z0-9!@#$%^&*(),.?":{}|<>\-_=+[\]\\/'`~;]+$/;
    if (newPass.length < 8 || newPass.length > 64 || !passwordRegex.test(newPass)) {
      return { error: 'Password must be 8-64 characters and use only letters, numbers, and symbols.' };
    }

    const supabase = getSupabaseAdmin();
    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, username, password, status, reset_token, reset_token_expiry')
      .eq('AccID', session.accId)
      .maybeSingle();

    if (error || !user) {
      return { error: 'User account not found.' };
    }

    if (isAccountBlocked(user.status)) {
      return { error: 'Not authenticated' };
    }

    if (
      !user.reset_token ||
      !user.reset_token_expiry ||
      new Date(user.reset_token_expiry).getTime() < Date.now()
    ) {
      return { error: 'Verification session expired. Please request a new code.' };
    }

    const { hash: storedHash, attemptsRemaining } = unpackOtpToken(user.reset_token);

    if (attemptsRemaining <= 0) {
      await supabase
        .from('UserAcc')
        .update({ reset_token: null, reset_token_expiry: null })
        .eq('AccID', user.AccID)
        .eq('reset_token', user.reset_token);
      return { error: 'Too many failed attempts. Please request a new verification code.' };
    }

    const expectedHash = hashOtpPayload(`password-reset:${user.AccID}:${trimmedCode}`);

    if (!timingSafeHexEqual(expectedHash, storedHash)) {
      const nextAttempts = attemptsRemaining - 1;
      if (nextAttempts <= 0) {
        await supabase
          .from('UserAcc')
          .update({ reset_token: null, reset_token_expiry: null })
          .eq('AccID', user.AccID)
          .eq('reset_token', user.reset_token);
        return { error: 'Verification session invalidated due to too many failed attempts.' };
      }

      await supabase
        .from('UserAcc')
        .update({ reset_token: packOtpToken(storedHash, nextAttempts) })
        .eq('AccID', user.AccID)
        .eq('reset_token', user.reset_token);

      return { error: 'Invalid verification code.' };
    }

    if (typeof user.password === 'string' && BCRYPT_PREFIX_REGEX.test(user.password)) {
      const isSameAsOld = await bcrypt.compare(newPass, user.password);
      if (isSameAsOld) {
        return { error: 'New password cannot be the same as your current password.' };
      }
    }

    const hashedPassword = await bcrypt.hash(newPass, 10);

    const { data: updatedUser, error: updateError } = await supabase
      .from('UserAcc')
      .update({
        password: hashedPassword,
        reset_token: null,
        reset_token_expiry: null,
      })
      .eq('AccID', user.AccID)
      .eq('reset_token', user.reset_token)
      .select('AccID')
      .maybeSingle();

    if (updateError) {
      return { error: 'Failed to update password in database.' };
    }
    if (!updatedUser) {
      return { error: 'Verification session expired. Please request a new code.' };
    }

    const nowIso = new Date().toISOString();

    await supabase.from('Audit').insert([
      {
        desc: `User '${user.username}' changed their account password`,
        AccID: user.AccID,
        created_at: nowIso,
      },
    ]);

    await supabase.from('Notification').insert([
      {
        desc: 'Password changed',
        AccID: user.AccID,
        created_at: nowIso,
        isRead: false,
      },
    ]);

    return { success: true };
  } catch {
    return { error: 'An unexpected error occurred.' };
  }
}

export async function logoutAction() {
  const cookieStore = await cookies();
  try {
    const session = decodeVerifiedSessionIgnoringExpiry(
      cookieStore.get(SESSION_COOKIE_NAME)?.value
    );

    if (session) {
      const supabase = getSupabaseAdmin();
      const { data: currentUser } = await supabase
        .from('UserAcc')
        .select('AccID, username')
        .eq('AccID', session.accId)
        .maybeSingle();

      if (currentUser) {
        await supabase.from('UserAcc').update({ last_seen: null }).eq('AccID', currentUser.AccID);
        await supabase.from('Audit').insert([
          {
            desc: `User '${currentUser.username}' logged out`,
            AccID: currentUser.AccID,
            created_at: new Date().toISOString(),
          },
        ]);
      }
    }
  } catch {
    // Still clear session cookies below
  }

  const expiredOpts = getCookieOptions(0);
  cookieStore.set({ name: SESSION_COOKIE_NAME, value: '', ...expiredOpts });
  cookieStore.set({ name: LEGACY_LAST_ACTIVE_COOKIE, value: '', ...expiredOpts });
  cookieStore.set({ name: DEVICE_COOKIE_NAME, value: '', ...expiredOpts });
  return { success: true };
}