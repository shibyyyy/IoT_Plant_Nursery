// app/dashboard/profile/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import nodemailer from 'nodemailer';

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return createClient(supabaseUrl, supabaseKey);
};

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT) || 587,
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]+$/;
const DATA_IMAGE_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_DATA_URL_LENGTH = 5_600_000;
const MAX_OTP_ATTEMPTS = 5;
const OTP_EXPIRY_MS = 60 * 1000; // 1 minute
const OTP_RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds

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
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!sessionUsername) {
      return { error: 'Not authenticated' };
    }

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('UserAcc')
      .select('username, email, profile, role')
      .ilike('username', sessionUsername)
      .single();

    if (error || !data) {
      return { error: 'Failed to load profile data.' };
    }

    return { data };
  } catch {
    return { error: 'An unexpected error occurred.' };
  }
}

export async function checkUsernameExistsAction(username: string) {
  try {
    const cookieStore = await cookies();
    const currentSessionUsername = cookieStore.get('sproutly_session')?.value;
    const trimmed = username.trim();

    if (
      !trimmed ||
      (currentSessionUsername && trimmed.toLowerCase() === currentSessionUsername.toLowerCase())
    ) {
      return { exists: false };
    }

    const supabase = getSupabase();
    const { data } = await supabase
      .from('UserAcc')
      .select('username')
      .ilike('username', trimmed)
      .maybeSingle();

    return { exists: !!data };
  } catch {
    return { exists: false };
  }
}

export async function checkEmailExistsAction(email: string) {
  try {
    const cookieStore = await cookies();
    const currentSessionUsername = cookieStore.get('sproutly_session')?.value;
    const trimmed = email.trim();

    if (!trimmed) {
      return { exists: false };
    }

    const supabase = getSupabase();
    const { data } = await supabase
      .from('UserAcc')
      .select('username, email')
      .ilike('email', trimmed)
      .maybeSingle();

    if (
      data &&
      (!currentSessionUsername ||
        data.username.toLowerCase() !== currentSessionUsername.toLowerCase())
    ) {
      return { exists: true };
    }
    return { exists: false };
  } catch {
    return { exists: false };
  }
}

// Dedicated action when ONLY the username is changed
export async function updateUsernameAction(newUsername: string) {
  try {
    const cookieStore = await cookies();
    const currentSessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!currentSessionUsername) {
      return { error: 'Not authenticated' };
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

    const supabase = getSupabase();

    const { data: currentUser } = await supabase
      .from('UserAcc')
      .select('AccID, username')
      .ilike('username', currentSessionUsername)
      .single();

    if (!currentUser) return { error: 'User not found.' };

    if (trimmedUsername === currentUser.username) {
      return { success: true };
    }

    if (trimmedUsername.toLowerCase() !== currentUser.username.toLowerCase()) {
      const { data: existingUser } = await supabase
        .from('UserAcc')
        .select('username')
        .ilike('username', trimmedUsername)
        .maybeSingle();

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
      name: 'sproutly_session',
      value: trimmedUsername,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24,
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
    const cookieStore = await cookies();
    const currentSessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!currentSessionUsername) {
      return { error: 'Not authenticated' };
    }

    const trimmedNewEmail = newEmail.trim();
    const trimmedUsername = newUsername !== undefined ? newUsername.trim() : undefined;

    if (!EMAIL_REGEX.test(trimmedNewEmail)) {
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

    const supabase = getSupabase();
    const { data: currentUser, error: userError } = await supabase
      .from('UserAcc')
      .select('AccID, username, email, reset_token_expiry')
      .ilike('username', currentSessionUsername)
      .single();

    if (userError || !currentUser) {
      return { error: 'User account not found.' };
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
      const { data: existingUsername } = await supabase
        .from('UserAcc')
        .select('username')
        .ilike('username', trimmedUsername)
        .maybeSingle();

      if (existingUsername) {
        return { error: 'Username is already taken.' };
      }
    }

    // Validate new email uniqueness
    const { data: existingEmail } = await supabase
      .from('UserAcc')
      .select('email')
      .ilike('email', trimmedNewEmail)
      .maybeSingle();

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
            <p>We received a request to change your Sproutly account email address to <strong>${trimmedNewEmail}</strong>.</p>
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
    const cookieStore = await cookies();
    const currentSessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!currentSessionUsername) {
      return { error: 'Not authenticated' };
    }

    const trimmedCode = verificationCode?.trim();
    const trimmedNewEmail = newEmail.trim();
    const trimmedUsername = newUsername !== undefined ? newUsername.trim() : undefined;

    if (!trimmedCode || trimmedCode.length !== 6) {
      return { error: 'Please enter the 6-digit verification code.' };
    }

    if (!EMAIL_REGEX.test(trimmedNewEmail)) {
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

    const supabase = getSupabase();
    const { data: currentUser, error: userError } = await supabase
      .from('UserAcc')
      .select('AccID, username, email, reset_token, reset_token_expiry')
      .ilike('username', currentSessionUsername)
      .single();

    if (userError || !currentUser) {
      return { error: 'User account not found.' };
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
        .eq('AccID', currentUser.AccID);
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
          .eq('AccID', currentUser.AccID);
        return {
          error: 'Too many failed attempts. This code has been invalidated—please request a new one.',
        };
      }

      await supabase
        .from('UserAcc')
        .update({ reset_token: packOtpToken(storedHash, nextAttempts) })
        .eq('AccID', currentUser.AccID);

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
      const { data: existingUsername } = await supabase
        .from('UserAcc')
        .select('username')
        .ilike('username', trimmedUsername)
        .maybeSingle();

      if (existingUsername) {
        return { error: 'Username is already taken.' };
      }
    }

    const { data: existingEmail } = await supabase
      .from('UserAcc')
      .select('email')
      .ilike('email', trimmedNewEmail)
      .maybeSingle();

    if (existingEmail && existingEmail.email.toLowerCase() !== currentUser.email.toLowerCase()) {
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

    const { error: updateError } = await supabase
      .from('UserAcc')
      .update(updatePayload)
      .eq('AccID', currentUser.AccID);

    if (updateError) {
      return { error: 'Failed to update profile in database.' };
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
        name: 'sproutly_session',
        value: trimmedUsername,
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 60 * 60 * 24,
      });
    }

    return { success: true };
  } catch {
    return { error: 'An unexpected error occurred while verifying your email change.' };
  }
}

export async function updateAvatarAction(profileUrl: string) {
  try {
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!sessionUsername) return { error: 'Not authenticated' };

    if (
      typeof profileUrl !== 'string' ||
      profileUrl.length > MAX_AVATAR_DATA_URL_LENGTH ||
      !DATA_IMAGE_REGEX.test(profileUrl)
    ) {
      return { error: 'Invalid or oversized image format. Please upload a valid JPEG, PNG, or WebP image.' };
    }

    const supabase = getSupabase();
    const { data: currentUser } = await supabase
      .from('UserAcc')
      .select('AccID, username')
      .ilike('username', sessionUsername)
      .single();

    if (!currentUser) return { error: 'User not found.' };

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
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!sessionUsername) return { error: 'Not authenticated' };

    const supabase = getSupabase();
    const { data: currentUser } = await supabase
      .from('UserAcc')
      .select('AccID, username')
      .ilike('username', sessionUsername)
      .single();

    if (!currentUser) return { error: 'User not found.' };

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
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!sessionUsername) {
      return { error: 'Not authenticated' };
    }

    const trimmedEmail = inputEmail?.trim().toLowerCase();
    if (!trimmedEmail) {
      return { error: 'Please enter your email address.' };
    }

    const supabase = getSupabase();
    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, email, reset_token_expiry')
      .ilike('username', sessionUsername)
      .single();

    if (error || !user) {
      return { error: 'User account not found.' };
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
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!sessionUsername) {
      return { error: 'Not authenticated' };
    }

    const trimmedCode = code?.trim();
    if (!trimmedCode || trimmedCode.length !== 6) {
      return { error: 'Please enter the 6-digit verification code.' };
    }

    const supabase = getSupabase();
    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, reset_token, reset_token_expiry')
      .ilike('username', sessionUsername)
      .single();

    if (error || !user || !user.reset_token || !user.reset_token_expiry) {
      return { error: 'No active verification code found. Please request a new one.' };
    }

    if (new Date(user.reset_token_expiry).getTime() < Date.now()) {
      return { error: 'Verification code has expired. Please request a new one.' };
    }

    const { hash: storedHash, attemptsRemaining } = unpackOtpToken(user.reset_token);

    if (attemptsRemaining <= 0) {
      await supabase
        .from('UserAcc')
        .update({ reset_token: null, reset_token_expiry: null })
        .eq('AccID', user.AccID);
      return { error: 'Too many failed attempts. Please request a new verification code.' };
    }

    const expectedHash = hashOtpPayload(`password-reset:${user.AccID}:${trimmedCode}`);

    if (!timingSafeHexEqual(expectedHash, storedHash)) {
      const nextAttempts = attemptsRemaining - 1;
      if (nextAttempts <= 0) {
        await supabase
          .from('UserAcc')
          .update({ reset_token: null, reset_token_expiry: null })
          .eq('AccID', user.AccID);
        return {
          error: 'Too many failed attempts. This code has been invalidated—please request a new one.',
        };
      }

      await supabase
        .from('UserAcc')
        .update({ reset_token: packOtpToken(storedHash, nextAttempts) })
        .eq('AccID', user.AccID);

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
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!sessionUsername) {
      return { error: 'Not authenticated' };
    }

    const passwordRegex = /^[a-zA-Z0-9!@#$%^&*(),.?":{}|<>\-_=+[\]\\/'`~;]+$/;
    if (newPass.length < 8 || newPass.length > 64 || !passwordRegex.test(newPass)) {
      return { error: 'Password must be 8-64 characters and use only letters, numbers, and symbols.' };
    }

    const supabase = getSupabase();
    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, username, password, reset_token, reset_token_expiry')
      .ilike('username', sessionUsername)
      .single();

    if (error || !user) {
      return { error: 'User account not found.' };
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
        .eq('AccID', user.AccID);
      return { error: 'Too many failed attempts. Please request a new verification code.' };
    }

    const expectedHash = hashOtpPayload(
      `password-reset:${user.AccID}:${(verificationCode || '').trim()}`
    );

    if (!timingSafeHexEqual(expectedHash, storedHash)) {
      const nextAttempts = attemptsRemaining - 1;
      if (nextAttempts <= 0) {
        await supabase
          .from('UserAcc')
          .update({ reset_token: null, reset_token_expiry: null })
          .eq('AccID', user.AccID);
        return { error: 'Verification session invalidated due to too many failed attempts.' };
      }

      await supabase
        .from('UserAcc')
        .update({ reset_token: packOtpToken(storedHash, nextAttempts) })
        .eq('AccID', user.AccID);

      return { error: 'Invalid verification code.' };
    }

    const isSameAsOld = await bcrypt.compare(newPass, user.password);
    if (isSameAsOld) {
      return { error: 'New password cannot be the same as your current password.' };
    }

    const hashedPassword = await bcrypt.hash(newPass, 10);

    const { error: updateError } = await supabase
      .from('UserAcc')
      .update({
        password: hashedPassword,
        reset_token: null,
        reset_token_expiry: null,
      })
      .eq('AccID', user.AccID);

    if (updateError) {
      return { error: 'Failed to update password in database.' };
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
  try {
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;

    if (sessionUsername) {
      const supabase = getSupabase();
      const { data: currentUser } = await supabase
        .from('UserAcc')
        .select('AccID, username')
        .ilike('username', sessionUsername)
        .maybeSingle();

      if (currentUser) {
        await supabase.from('Audit').insert([
          {
            desc: `User '${currentUser.username}' logged out`,
            AccID: currentUser.AccID,
            created_at: new Date().toISOString(),
          },
        ]);
      }
    }

    cookieStore.delete('sproutly_session');
    return { success: true };
  } catch {
    return { success: true };
  }
}