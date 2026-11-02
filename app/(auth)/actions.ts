// app/(auth)/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
// Use SERVICE_ROLE_KEY if available to bypass RLS, or fallback to ANON_KEY
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  '';

const supabase = createClient(supabaseUrl, supabaseKey);

export async function loginAction(prevState: any, formData: FormData) {
  const username = (formData.get('username') as string)?.trim();
  const password = formData.get('password') as string;

  if (!username || !password) {
    return { error: 'Please fill in all fields.' };
  }

  try {
    // 1. Fetch user case-insensitively using ilike and maybeSingle()
    const { data: user, error } = await supabase
      .from('UserAcc')
      .select('*')
      .ilike('username', username)
      .maybeSingle();

    if (error || !user) {
      console.error('Login user lookup failed or RLS blocked query:', error);
      return { error: 'Invalid username or password.' };
    }

    // 2. Validate password (supports both bcrypt hash AND plain text fallback for manually seeded accounts)
    let isPasswordValid = false;
    
    if (user.password && (user.password.startsWith('$2a$') || user.password.startsWith('$2b$'))) {
      isPasswordValid = bcrypt.compareSync(password, user.password);
    } else {
      // Plaintext fallback if inserted manually in Supabase table editor
      isPasswordValid = user.password === password;
    }

    if (!isPasswordValid) {
      return { error: 'Invalid username or password.' };
    }

    // 3. Check Account Status
    const accountStatus = user.status ? user.status.toLowerCase() : 'active';

    if (accountStatus === 'pending') {
      return { error: 'Account registration is still under review.' };
    }
    if (accountStatus === 'deactivated') {
      return { error: 'Account deactivated, contact the Admin.' };
    }
    if (accountStatus === 'rejected') {
      return { error: 'Account registration rejected, contact the Admin.' };
    }

    // 4. Set Session Cookie
    const cookieStore = await cookies();
    cookieStore.set({
      name: 'sproutly_session',
      value: user.username.trim(),
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24, // 24 hours
    });

  } catch (err: any) {
    if (err.message === 'NEXT_REDIRECT' || err.digest?.startsWith('NEXT_REDIRECT')) {
      throw err;
    }
    console.error('Login error:', err);
    return { error: 'An unexpected error occurred. Please try again.' };
  }

  redirect('/dashboard');
}

export async function logoutAction() {
  const cookieStore = await cookies();
  cookieStore.delete('sproutly_session');
  redirect('/login');
}

export async function registerAction(prevState: any, formData: FormData) {
  const username = (formData.get('username') as string)?.trim();
  const email = (formData.get('email') as string)?.trim();
  const password = formData.get('password') as string;
  const confirmPassword = formData.get('confirmPassword') as string;

  if (!username || !email || !password || !confirmPassword) {
    return { error: 'Please fill in all fields.' };
  }

  if (password !== confirmPassword) {
    return { error: 'Passwords do not match.' };
  }

  if (password.length < 6) {
    return { error: 'Password must be at least 6 characters long.' };
  }

  try {
    const { data: existingUser } = await supabase
      .from('UserAcc')
      .select('username, email')
      .or(`username.ilike.${username},email.ilike.${email}`)
      .maybeSingle();

    if (existingUser) {
      return { error: 'Username or email is already taken.' };
    }

    const salt = bcrypt.genSaltSync(10);
    const hashedPassword = bcrypt.hashSync(password, salt);

    const { error: insertError } = await supabase
      .from('UserAcc')
      .insert([
        {
          username: username,
          email: email,
          password: hashedPassword,
        }
      ]);

    if (insertError) {
      console.error('Registration insert error:', insertError);
      return { error: `Database error: ${insertError.message}` };
    }

  } catch (err: any) {
    if (err.message === 'NEXT_REDIRECT' || err.digest?.startsWith('NEXT_REDIRECT')) {
      throw err;
    }
    console.error('Unexpected registration error:', err);
    return { error: 'An unexpected error occurred. Please try again.' };
  }

  redirect('/login?registered=true');
}