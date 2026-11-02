// app/dashboard/profile/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

// Use the Service Role Key to bypass RLS securely on the server
const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return createClient(supabaseUrl, supabaseKey);
};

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
      .select('username, email')
      .eq('username', sessionUsername)
      .single();

    if (error || !data) {
      console.error("Supabase fetch error:", error?.message);
      return { error: 'Failed to load profile data.' };
    }

    return { data };
  } catch (err) {
    console.error("Unexpected fetch error:", err);
    return { error: 'An unexpected error occurred.' };
  }
}

export async function updateProfileDataAction(newUsername: string, newEmail: string) {
  try {
    const cookieStore = await cookies();
    const currentSessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!currentSessionUsername) {
      return { error: 'Not authenticated' };
    }

    const supabase = getSupabase();
    
    // Check if the new username is already taken by someone else
    if (newUsername !== currentSessionUsername) {
      const { data: existingUser } = await supabase
        .from('UserAcc')
        .select('username')
        .eq('username', newUsername)
        .maybeSingle();

      if (existingUser) {
        return { error: 'Username is already taken.' };
      }
    }

    const { error } = await supabase
      .from('UserAcc')
      .update({ username: newUsername, email: newEmail })
      .eq('username', currentSessionUsername);

    if (error) {
      console.error("Supabase update error:", error.message);
      return { error: 'Failed to update profile in database.' };
    }

    // If the username changed, update the session cookie to match
    if (newUsername !== currentSessionUsername) {
      cookieStore.set({
        name: 'sproutly_session',
        value: newUsername,
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 60 * 60 * 24, // 24 hours
      });
    }

    return { success: true };
  } catch (err) {
    console.error("Unexpected update error:", err);
    return { error: 'An unexpected error occurred.' };
  }
}