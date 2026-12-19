// app/(auth)/actions.ts
'use server';

import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { getSupabaseAdmin } from '../dashboard/rbac';
import {
  DEVICE_COOKIE_NAME,
  LEGACY_LAST_ACTIVE_COOKIE,
  SESSION_COOKIE_NAME,
  SESSION_IDLE_TIMEOUT_SECONDS,
  createSessionToken,
  decodeVerifiedSessionIgnoringExpiry,
  getCookieOptions,
} from '../dashboard/session';

const MAX_LOGIN_ATTEMPTS = 3;
const LOGIN_LOCKDOWN_SECONDS = 30;
const LOGIN_LOCKDOWN_MS = LOGIN_LOCKDOWN_SECONDS * 1000;
const LOGIN_GUARD_COOKIE = 'sproutly_login_guard';
const MAX_IDENTIFIER_LENGTH = 254;
const MAX_PASSWORD_LENGTH = 128;
const RESET_TOKEN_REGEX = /^[a-f0-9]{64}$/i;
const BCRYPT_PREFIX_REGEX = /^\$2[aby]\$/;
const BLOCKED_STATUSES = ['deactivated', 'inactive', 'pending', 'rejected', 'deleted'];
const GENERIC_FORGOT_PASSWORD_MESSAGE =
  'If an active account matches that email, password reset instructions have been sent.';

interface LoginGuardPayload {
  attempts: number;
  lockedUntil: number | null;
}

// Configure the Gmail SMTP Transporter
const smtpPort = Number(process.env.SMTP_PORT) || 587;
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: smtpPort,
  secure: smtpPort === 465, // true for port 465, false for 587
  requireTLS: smtpPort !== 465,
  tls: {
    minVersion: 'TLSv1.2',
  },
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

let dummyPasswordHashPromise: Promise<string> | null = null;
function getDummyPasswordHash(): Promise<string> {
  if (!dummyPasswordHashPromise) {
    dummyPasswordHashPromise = bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
  }
  return dummyPasswordHashPromise;
}

function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function hashResetToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function getTrustedBaseUrl(): string {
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
}

function getLoginGuardSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new Error('Missing or weak SESSION_SECRET environment variable (minimum 32 characters).');
  }
  return secret;
}

function signLoginGuard(payload: LoginGuardPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getLoginGuardSecret())
    .update(`login-guard:${encoded}`)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function parseLoginGuard(rawValue?: string): LoginGuardPayload {
  if (!rawValue) return { attempts: 0, lockedUntil: null };
  const parts = rawValue.split('.');
  if (parts.length !== 2) return { attempts: 0, lockedUntil: null };

  const [encoded, sig] = parts;
  if (!/^[A-Za-z0-9_-]+$/.test(encoded) || !/^[A-Za-z0-9_-]+$/.test(sig)) {
    return { attempts: 0, lockedUntil: null };
  }

  const expectedSig = crypto
    .createHmac('sha256', getLoginGuardSecret())
    .update(`login-guard:${encoded}`)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { attempts: 0, lockedUntil: null };
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    const attempts = Number.isFinite(parsed?.attempts)
      ? Math.min(1000, Math.max(0, Math.floor(Number(parsed.attempts))))
      : 0;
    const lockedUntil =
      typeof parsed?.lockedUntil === 'number' && Number.isFinite(parsed.lockedUntil)
        ? parsed.lockedUntil
        : null;
    return { attempts, lockedUntil };
  } catch {
    return { attempts: 0, lockedUntil: null };
  }
}

async function setLoginGuardCookie(
  cookieStore: Awaited<ReturnType<typeof cookies>>,
  payload: LoginGuardPayload
) {
  cookieStore.set({
    name: LOGIN_GUARD_COOKIE,
    value: signLoginGuard(payload),
    ...getCookieOptions(15 * 60),
  });
}

function clearLoginGuardCookie(cookieStore: Awaited<ReturnType<typeof cookies>>) {
  cookieStore.set({
    name: LOGIN_GUARD_COOKIE,
    value: '',
    ...getCookieOptions(0),
  });
}

export async function getLoginLockStatusAction() {
  const cookieStore = await cookies();
  const guard = parseLoginGuard(cookieStore.get(LOGIN_GUARD_COOKIE)?.value);

  if (guard.lockedUntil && Date.now() < guard.lockedUntil) {
    return {
      lockedUntil: guard.lockedUntil,
      failedAttempts: guard.attempts,
    };
  }

  if (guard.lockedUntil && Date.now() >= guard.lockedUntil) {
    clearLoginGuardCookie(cookieStore);
  }

  return {
    lockedUntil: null,
    failedAttempts: guard.lockedUntil ? 0 : guard.attempts,
  };
}

export async function loginAction(prevState: any, formData: FormData) {
  const rawIdentifier = formData.get('identifier') ?? formData.get('username');
  const identifier = typeof rawIdentifier === 'string' ? rawIdentifier.trim() : '';
  const rawPassword = formData.get('password');
  const password = typeof rawPassword === 'string' ? rawPassword : '';

  const cookieStore = await cookies();
  let guard = parseLoginGuard(cookieStore.get(LOGIN_GUARD_COOKIE)?.value);

  // Enforce active 30-second lockdown before any credential check
  if (guard.lockedUntil && Date.now() < guard.lockedUntil) {
    return {
      error: `Too many failed login attempts.`,
      identifier,
      lockedUntil: guard.lockedUntil,
      failedAttempts: guard.attempts,
    };
  }

  // Clear expired lockdown so the user starts fresh after 30 seconds
  if (guard.lockedUntil && Date.now() >= guard.lockedUntil) {
    guard = { attempts: 0, lockedUntil: null };
    clearLoginGuardCookie(cookieStore);
  }

  if (!identifier || !password) {
    return {
      error: 'Please fill in all fields.',
      identifier,
      lockedUntil: null,
      failedAttempts: guard.attempts,
    };
  }

  const recordFailedAttempt = async () => {
    const nextAttempts = guard.attempts + 1;

    if (nextAttempts >= MAX_LOGIN_ATTEMPTS) {
      const lockedUntil = Date.now() + LOGIN_LOCKDOWN_MS;
      await setLoginGuardCookie(cookieStore, {
        attempts: nextAttempts,
        lockedUntil,
      });

      return {
        error: `Too many failed login attempts. Please wait ${LOGIN_LOCKDOWN_SECONDS} seconds before trying again.`,
        identifier,
        lockedUntil,
        failedAttempts: nextAttempts,
      };
    }

    await setLoginGuardCookie(cookieStore, {
      attempts: nextAttempts,
      lockedUntil: null,
    });

    const attemptsRemaining = MAX_LOGIN_ATTEMPTS - nextAttempts;
    return {
      error: `Invalid username/email or password. (${attemptsRemaining} attempt${
        attemptsRemaining === 1 ? '' : 's'
      } remaining before 30s lockdown)`,
      identifier,
      lockedUntil: null,
      failedAttempts: nextAttempts,
    };
  };

  if (
    identifier.length > MAX_IDENTIFIER_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH ||
    identifier.includes('*') ||
    identifier.includes('%') ||
    identifier.includes('\\')
  ) {
    await bcrypt.compare(password.slice(0, MAX_PASSWORD_LENGTH), await getDummyPasswordHash());
    return await recordFailedAttempt();
  }

  try {
    const supabase = getSupabaseAdmin();
    const primaryColumn = identifier.includes('@') ? 'email' : 'username';
    const secondaryColumn = identifier.includes('@') ? 'username' : 'email';
    const escapedIdentifier = escapeIlikePattern(identifier);
    const lowerIdentifier = identifier.toLowerCase();

    let { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, username, email, password, status')
      .ilike(primaryColumn, escapedIdentifier)
      .maybeSingle();

    if (!error && !user) {
      const fallback = await supabase
        .from('UserAcc')
        .select('AccID, username, email, password, status')
        .ilike(secondaryColumn, escapedIdentifier)
        .maybeSingle();
      user = fallback.data;
      error = fallback.error;
    }

    const matchesExact =
      !!user &&
      (user.username?.toLowerCase() === lowerIdentifier ||
        user.email?.toLowerCase() === lowerIdentifier);

    if (error || !user || !matchesExact) {
      if (error) console.error('Login user lookup failed:', error.code || error.message);
      await bcrypt.compare(password, await getDummyPasswordHash());
      return await recordFailedAttempt();
    }

    let isPasswordValid = false;
    if (typeof user.password === 'string' && BCRYPT_PREFIX_REGEX.test(user.password)) {
      isPasswordValid = await bcrypt.compare(password, user.password);
    } else {
      await bcrypt.compare(password, await getDummyPasswordHash());
    }

    if (!isPasswordValid) {
      return await recordFailedAttempt();
    }

    const accountStatus = user.status ? user.status.toLowerCase() : 'active';
    if (accountStatus === 'pending') {
      return {
        error: 'Account registration is still under review.',
        identifier,
        lockedUntil: null,
        failedAttempts: guard.attempts,
      };
    }
    if (accountStatus === 'deactivated' || accountStatus === 'inactive') {
      return {
        error: 'Account deactivated, contact the Admin.',
        identifier,
        lockedUntil: null,
        failedAttempts: guard.attempts,
      };
    }
    if (accountStatus === 'rejected' || accountStatus === 'deleted') {
      return {
        error: 'Account registration rejected, contact the Admin.',
        identifier,
        lockedUntil: null,
        failedAttempts: guard.attempts,
      };
    }

    // Clear failed attempt tracker and any stale device/legacy cookies on fresh login
    clearLoginGuardCookie(cookieStore);
    const expiredOpts = getCookieOptions(0);
    cookieStore.set({ name: DEVICE_COOKIE_NAME, value: '', ...expiredOpts });
    cookieStore.set({ name: LEGACY_LAST_ACTIVE_COOKIE, value: '', ...expiredOpts });

    cookieStore.set({
      name: SESSION_COOKIE_NAME,
      value: createSessionToken({
        accId: user.AccID,
        username: user.username.trim(),
      }),
      ...getCookieOptions(SESSION_IDLE_TIMEOUT_SECONDS),
    });
  } catch (err: any) {
    if (err.message === 'NEXT_REDIRECT' || err.digest?.startsWith('NEXT_REDIRECT')) throw err;
    console.error('Login error:', err);
    return {
      error: 'An unexpected error occurred. Please try again.',
      identifier,
      lockedUntil: null,
      failedAttempts: guard.attempts,
    };
  }

  redirect('/dashboard');
}

export async function logoutAction() {
  const cookieStore = await cookies();
  const session = decodeVerifiedSessionIgnoringExpiry(
    cookieStore.get(SESSION_COOKIE_NAME)?.value
  );

  if (session) {
    try {
      const supabase = getSupabaseAdmin();
      await supabase.from('UserAcc').update({ last_seen: null }).eq('AccID', session.accId);
    } catch (err) {
      console.error('Error clearing last_seen on logout:', err);
    }
  }

  const expiredOpts = getCookieOptions(0);
  cookieStore.set({ name: SESSION_COOKIE_NAME, value: '', ...expiredOpts });
  cookieStore.set({ name: LEGACY_LAST_ACTIVE_COOKIE, value: '', ...expiredOpts });
  cookieStore.set({ name: DEVICE_COOKIE_NAME, value: '', ...expiredOpts });

  redirect('/');
}

export async function forgotPasswordAction(prevState: any, formData: FormData) {
  const rawEmail = formData.get('email');
  const email = typeof rawEmail === 'string' ? rawEmail.trim() : '';

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!email || email.length > MAX_IDENTIFIER_LENGTH || !emailRegex.test(email)) {
    return {
      success: true,
      message: GENERIC_FORGOT_PASSWORD_MESSAGE,
    };
  }

  try {
    const supabase = getSupabaseAdmin();

    // 1. Check if the email exists in UserAcc
    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, email, status')
      .ilike('email', escapeIlikePattern(email))
      .maybeSingle();

    if (error) {
      console.error('Forgot password lookup error:', error.code || error.message);
      return { error: 'An unexpected error occurred. Please try again.', email };
    }

    const matchesExact = !!user && user.email?.toLowerCase() === email.toLowerCase();
    const accountStatus = user?.status ? user.status.toLowerCase() : 'active';

    // 2. Return the same message for missing or restricted accounts to prevent enumeration
    if (!user || !matchesExact || BLOCKED_STATUSES.includes(accountStatus)) {
      return {
        success: true,
        message: GENERIC_FORGOT_PASSWORD_MESSAGE,
      };
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenHash = hashResetToken(resetToken);
    const expiry = new Date(Date.now() + 3600000).toISOString();

    const { error: updateError } = await supabase
      .from('UserAcc')
      .update({ reset_token: resetTokenHash, reset_token_expiry: expiry })
      .eq('AccID', user.AccID);

    if (updateError) throw updateError;

    const baseUrl = getTrustedBaseUrl();
    const resetLink = `${baseUrl}/reset-password?token=${encodeURIComponent(resetToken)}`;

    // Send the email via Gmail SMTP
    await transporter.sendMail({
      from: `"Sproutly Support" <${process.env.SMTP_USER}>`,
      to: user.email,
      subject: 'Reset your Sproutly Password',
      html: `
        <div style="font-family: sans-serif; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h2 style="color: #1da055;">Password Reset Request</h2>
          <p>You requested to reset your password. Click the button below to set a new password:</p>
          <p style="margin: 30px 0;">
            <a href="${resetLink}" style="display:inline-block;padding:12px 24px;background-color:#1da055;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold;">Reset Password</a>
          </p>
          <p style="color: #666; font-size: 14px;">This link will expire in 1 hour.</p>
          <p style="color: #666; font-size: 14px;">If you didn't request this, you can safely ignore this email.</p>
        </div>
      `,
    });

    return {
      success: true,
      message: GENERIC_FORGOT_PASSWORD_MESSAGE,
    };
  } catch (err: any) {
    console.error('Forgot password error:', err?.code || err?.message || 'Unknown error');
    return { error: 'An unexpected error occurred. Please try again.', email };
  }
}

export async function resetPasswordAction(prevState: any, formData: FormData) {
  const rawToken = formData.get('token');
  const rawPassword = formData.get('password');
  const rawConfirmPassword = formData.get('confirmPassword');

  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  const password = typeof rawPassword === 'string' ? rawPassword : '';
  const confirmPassword = typeof rawConfirmPassword === 'string' ? rawConfirmPassword : '';

  if (!token || !RESET_TOKEN_REGEX.test(token)) {
    return { error: 'Invalid or missing reset token.' };
  }
  if (!password || !confirmPassword) return { error: 'Please fill in all fields.' };
  if (password !== confirmPassword) return { error: 'Passwords do not match.' };
  if (password.length < 8 || password.length > 64) {
    return { error: 'Password must be 8-64 characters.' };
  }

  try {
    const supabase = getSupabaseAdmin();
    const tokenHash = hashResetToken(token);

    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, password, status, reset_token_expiry')
      .eq('reset_token', tokenHash)
      .maybeSingle();

    if (error || !user) return { error: 'Invalid or expired reset token.' };

    const accountStatus = user.status ? user.status.toLowerCase() : 'active';
    if (BLOCKED_STATUSES.includes(accountStatus)) {
      return { error: 'Invalid or expired reset token.' };
    }

    if (!user.reset_token_expiry || new Date(user.reset_token_expiry).getTime() < Date.now()) {
      return { error: 'This reset link has expired. Please request a new one.' };
    }

    // Prevent reusing the currently stored password
    let isSamePassword = false;
    if (typeof user.password === 'string' && BCRYPT_PREFIX_REGEX.test(user.password)) {
      isSamePassword = await bcrypt.compare(password, user.password);
    }

    if (isSamePassword) {
      return {
        error: 'You already used this password. Would you like to login again?',
        isSamePassword: true,
      };
    }

    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(password, salt);

    const { data: updatedUser, error: updateError } = await supabase
      .from('UserAcc')
      .update({
        password: hashedPassword,
        reset_token: null,
        reset_token_expiry: null,
      })
      .eq('AccID', user.AccID)
      .eq('reset_token', tokenHash)
      .select('AccID')
      .maybeSingle();

    if (updateError) throw updateError;
    if (!updatedUser) return { error: 'Invalid or expired reset token.' };
  } catch (err: any) {
    if (err.message === 'NEXT_REDIRECT' || err.digest?.startsWith('NEXT_REDIRECT')) throw err;
    console.error('Reset password error:', err);
    return { error: 'An unexpected error occurred. Please try again.' };
  }

  redirect('/?reset=success');
}