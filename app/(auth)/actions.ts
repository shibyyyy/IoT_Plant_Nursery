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
    if (accountStatus === 'deactivated') return { error: 'Account deactivated, contact the Admin.' };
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
  redirect('/login');
}

export async function registerAction(prevState: any, formData: FormData) {
  const username = (formData.get('username') as string)?.trim();
  const email = (formData.get('email') as string)?.trim();
  const password = formData.get('password') as string;
  const confirmPassword = formData.get('confirmPassword') as string;

  if (!username || !email || !password || !confirmPassword) return { error: 'Please fill in all fields.' };
  if (username.length < 8 || username.length > 12) return { error: 'Username must be between 8 and 12 characters.' };

  const emailRegex = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,3}$/;
  if (!emailRegex.test(email)) return { error: 'Please enter a valid email address (e.g., @gmail.com).' };

  if (password !== confirmPassword) return { error: 'Passwords do not match.' };
  if (password.length < 8 || password.length > 64) return { error: 'Password must be between 8 and 64 characters long.' };

  const validPasswordRegex = /^[a-zA-Z0-9!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]*$/;
  if (!validPasswordRegex.test(password)) return { error: 'Password contains invalid characters. Use only letters, numbers, and symbols.' };

  try {
    const { data: existingUser } = await supabase
      .from('UserAcc')
      .select('username, email')
      .or(`username.ilike.${username},email.ilike.${email}`)
      .maybeSingle();

    if (existingUser) {
      if (existingUser.username.toLowerCase() === username.toLowerCase()) return { error: 'Username is already taken.' };
      return { error: 'Email is already registered.' };
    }

    const salt = bcrypt.genSaltSync(10);
    const hashedPassword = bcrypt.hashSync(password, salt);

    const { error: insertError } = await supabase.from('UserAcc').insert([{ username, email, password: hashedPassword }]);
    if (insertError) return { error: `Database error: ${insertError.message}` };

  } catch (err: any) {
    if (err.message === 'NEXT_REDIRECT' || err.digest?.startsWith('NEXT_REDIRECT')) throw err;
    console.error('Unexpected registration error:', err);
    return { error: 'An unexpected error occurred. Please try again.' };
  }

  redirect('/login?registered=true');
}

export async function forgotPasswordAction(prevState: any, formData: FormData) {
  const email = (formData.get('email') as string)?.trim();

  if (!email) return { error: 'Please enter your email address.' };

  const emailRegex = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,3}$/;
  if (!emailRegex.test(email)) return { error: 'Please enter a valid email address.' };

  try {
    // 1. Fetch user including their status
    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, email, status')
      .ilike('email', email)
      .maybeSingle();

    if (error) return { error: 'An unexpected error occurred. Please try again.' };
    if (!user) return { success: true, message: 'If an account exists, a reset link will be sent.' };

    // 2. Check if account is restricted (Pending, Deactivated, Rejected/Deleted)
    const accountStatus = user.status ? user.status.toLowerCase() : 'active';
    
    if (accountStatus === 'pending') {
      return { error: 'This account is under review.' };
    }
    if (accountStatus === 'deactivated') {
      return { error: 'This account is deactivated.' };
    }
    if (['rejected', 'deleted'].includes(accountStatus)) {
      return { error: 'This account does not exist.' };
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
      `
    });

    return { success: true, message: 'If an account exists, a reset link has been sent to your email.' };

  } catch (err: any) {
    console.error('Forgot password error:', err);
    return { error: 'An unexpected error occurred. Please try again.' };
  }
}

export async function resetPasswordAction(prevState: any, formData: FormData) {
  const token = formData.get('token') as string;
  const password = formData.get('password') as string;
  const confirmPassword = formData.get('confirmPassword') as string;

  if (!token) return { error: 'Invalid or missing reset token.' };
  if (!password || !confirmPassword) return { error: 'Please fill in all fields.' };
  if (password !== confirmPassword) return { error: 'Passwords do not match.' };
  if (password.length < 8 || password.length > 64) return { error: 'Password must be 8-64 characters.' };

  try {
    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('AccID, reset_token_expiry')
      .eq('reset_token', token)
      .maybeSingle();

    if (error || !user) return { error: 'Invalid or expired reset token.' };

    if (new Date(user.reset_token_expiry).getTime() < Date.now()) {
      return { error: 'This reset link has expired. Please request a new one.' };
    }

    const salt = bcrypt.genSaltSync(10);
    const hashedPassword = bcrypt.hashSync(password, salt);

    const { error: updateError } = await supabase
      .from('UserAcc')
      .update({ 
        password: hashedPassword,
        reset_token: null,
        reset_token_expiry: null
      })
      .eq('AccID', user.AccID);

    if (updateError) throw updateError;

  } catch (err: any) {
    console.error('Reset password error:', err);
    return { error: 'An unexpected error occurred. Please try again.' };
  }

  redirect('/login?reset=success');
}