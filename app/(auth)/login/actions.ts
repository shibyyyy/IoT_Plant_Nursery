// app/(auth)/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
  return createClient(supabaseUrl, supabaseKey);
};

export async function loginAction(prevState: any, formData: FormData) {
  try {
    const username = formData.get('username')?.toString().trim() || '';
    const password = formData.get('password')?.toString() || '';

    if (!username || !password) {
      return { error: 'Please enter both username and password.' };
    }

    const supabase = getSupabase();

    // 1. Fetch user account by username
    const { data: user, error: dbError } = await supabase
      .from('UserAcc')
      .select('*')
      .eq('username', username)
      .maybeSingle();

    if (dbError || !user) {
      return { error: 'Invalid username or password.' };
    }

    // 2. Check account approval status
    const status = (user.status || '').toLowerCase();
    if (status === 'pending') {
      return { error: 'Your account is pending admin approval.' };
    }
    if (status === 'rejected' || status === 'deactivated') {
      return { error: 'Your account has been deactivated or rejected.' };
    }

    // 3. Verify password using bcryptjs
    const isPasswordValid = bcrypt.compareSync(password, user.password);
    if (!isPasswordValid) {
      return { error: 'Invalid username or password.' };
    }

    // 4. Update last_seen timestamp on successful login
    await supabase
      .from('UserAcc')
      .update({ last_seen: new Date().toISOString() })
      .eq('AccID', user.AccID);

    // 5. Set session cookie (sproutly_session)
    const cookieStore = await cookies();
    cookieStore.set('sproutly_session', user.username, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7 // 1 week
    });

  } catch (err: any) {
    console.error('Unexpected error in loginAction:', err);
    return { error: 'An unexpected error occurred during login.' };
  }

  // Redirect to dashboard overview upon successful authentication
  redirect('/dashboard');
}