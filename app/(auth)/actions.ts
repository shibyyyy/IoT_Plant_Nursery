// app/(auth)/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import crypto from 'crypto';
import nodemailer from 'nodemailer';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  '';

const supabase = createClient(supabaseUrl, supabaseKey);

// Configure the Gmail SMTP Transporter
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT) || 587,
  secure: false, // true for port 465, false for 587
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

export async function loginAction(prevState: any, formData: FormData) {
  const username = (formData.get('username') as string)?.trim();
  const password = formData.get('password') as string;

  if (!username || !password) {
    return { error: 'Please fill in all fields.' };
  }

  try {
    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('*')
      .ilike('username', username)
      .maybeSingle();

    if (error || !user) {
      console.error('Login user lookup failed:', error);
      return { error: 'Invalid username or password.' };
    }

    let isPasswordValid = false;
    if (user.password && (user.password.startsWith('$2a$') || user.password.startsWith('$2b$'))) {
      isPasswordValid = bcrypt.compareSync(password, user.password);
    } else {
      isPasswordValid = user.password === password;
    }

    if (!isPasswordValid) return { error: 'Invalid username or password.' };

    const accountStatus = user.status ? user.status.toLowerCase() : 'active';
    if (accountStatus === 'pending') return { error: 'Account registration is still under review.' };
    if (accountStatus === 'deactivated' || accountStatus === 'inactive') {
      return { error: 'Account deactivated, contact the Admin.' };
    }
    if (accountStatus === 'rejected') return { error: 'Account registration rejected, contact the Admin.' };

    const cookieStore = await cookies();
    cookieStore.set({
      name: 'sproutly_session',
      value: user.username.trim(),
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24,
    });
  } catch (err: any) {
    if (err.message === 'NEXT_REDIRECT' || err.digest?.startsWith('NEXT_REDIRECT')) throw err;
    console.error('Login error:', err);
    return { error: 'An unexpected error occurred. Please try again.' };
  }

  redirect('/dashboard');
}

export async function logoutAction() {
  const cookieStore = await cookies();
  const sessionUsername = cookieStore.get('sproutly_session')?.value;

  if (sessionUsername) {
    try {
      await supabase.from('UserAcc').update({ last_seen: null }).eq('username', sessionUsername);
    } catch (err) {
      console.error('Error clearing last_seen on logout:', err);
    }
  }

  cookieStore.delete('sproutly_session');
  redirect('/');
}

export async function forgotPasswordAction(prevState: any, formData: FormData) {
  const email = (formData.get('email') as string)?.trim();

  if (!email) {
    return { error: 'Please enter your email address.', email: '' };
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!emailRegex.test(email)) {
    return { error: 'Please enter a valid email address.', email };
  }

  try {
    // 1. Check if the email exists in UserAcc
    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, email, status')
      .ilike('email', email)
      .maybeSingle();

    if (error) {
      return { error: 'An unexpected error occurred. Please try again.', email };
    }

    if (!user) {
      return { error: 'Account does not exist.', email };
    }

    // 2. Check if account is restricted
    const accountStatus = user.status ? user.status.toLowerCase() : 'active';

    if (accountStatus === 'pending') {
      return { error: 'This account is under review.', email };
    }
    if (accountStatus === 'deactivated' || accountStatus === 'inactive') {
      return { error: 'This account is deactivated.', email };
    }
    if (['rejected', 'deleted'].includes(accountStatus)) {
      return { error: 'Account does not exist.', email };
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    const expiry = new Date(Date.now() + 3600000).toISOString();

    const { error: updateError } = await supabase
      .from('UserAcc')
      .update({ reset_token: resetToken, reset_token_expiry: expiry })
      .eq('AccID', user.AccID);

    if (updateError) throw updateError;

    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000';
    const resetLink = `${baseUrl}/reset-password?token=${resetToken}`;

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
      message: 'Password reset instructions have been sent to your email.',
    };
  } catch (err: any) {
    console.error('Forgot password error:', err);
    return { error: 'An unexpected error occurred. Please try again.', email };
  }
}

export async function resetPasswordAction(prevState: any, formData: FormData) {
  const token = formData.get('token') as string;
  const password = formData.get('password') as string;
  const confirmPassword = formData.get('confirmPassword') as string;

  if (!token) return { error: 'Invalid or missing reset token.' };
  if (!password || !confirmPassword) return { error: 'Please fill in all fields.' };
  if (password !== confirmPassword) return { error: 'Passwords do not match.' };
  if (password.length < 8 || password.length > 64) {
    return { error: 'Password must be 8-64 characters.' };
  }

  try {
    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, password, reset_token_expiry')
      .eq('reset_token', token)
      .maybeSingle();

    if (error || !user) return { error: 'Invalid or expired reset token.' };

    if (new Date(user.reset_token_expiry).getTime() < Date.now()) {
      return { error: 'This reset link has expired. Please request a new one.' };
    }

    // Prevent reusing the currently stored password
    let isSamePassword = false;
    if (user.password && (user.password.startsWith('$2a$') || user.password.startsWith('$2b$'))) {
      isSamePassword = bcrypt.compareSync(password, user.password);
    } else {
      isSamePassword = user.password === password;
    }

    if (isSamePassword) {
      return {
        error: 'You already used this password. Would you like to login again?',
        isSamePassword: true,
      };
    }

    const salt = bcrypt.genSaltSync(10);
    const hashedPassword = bcrypt.hashSync(password, salt);

    const { error: updateError } = await supabase
      .from('UserAcc')
      .update({
        password: hashedPassword,
        reset_token: null,
        reset_token_expiry: null,
      })
      .eq('AccID', user.AccID);

    if (updateError) throw updateError;
  } catch (err: any) {
    console.error('Reset password error:', err);
    return { error: 'An unexpected error occurred. Please try again.' };
  }

  redirect('/?reset=success');
}