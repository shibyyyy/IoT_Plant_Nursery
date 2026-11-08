// app/(auth)/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
  return createClient(supabaseUrl, supabaseKey);
};

export async function registerAction(prevState: any, formData: FormData) {
  try {
    const username = formData.get('username')?.toString().trim() || '';
    const email = formData.get('email')?.toString().trim() || '';
    const password = formData.get('password')?.toString() || '';
    const confirmPassword = formData.get('confirmPassword')?.toString() || '';

    // 1. Validate username length (8-12 characters)
    if (username.length < 8 || username.length > 12) {
      return { error: 'Username must be between 8 and 12 characters.' };
    }

    // 2. Validate strict email formatting with 2-3 letter extension (e.g., .com, .org, .edu, .ph)
    const emailRegex = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,3}$/;
    if (!emailRegex.test(email)) {
      return { error: 'Please enter a valid email address with a 2-3 letter extension (e.g., .com, .org, .ph).' };
    }

    // 3. Validate password length (8-64 characters)
    if (password.length < 8 || password.length > 64) {
      return { error: 'Password must be between 8 and 64 characters.' };
    }

    // 4. Validate password match
    if (password !== confirmPassword) {
      return { error: 'Passwords do not match.' };
    }

    const supabase = getSupabase();

    // 5. Check if username or email already exists in UserAcc
    const { data: existingUser, error: checkError } = await supabase
      .from('UserAcc')
      .select('username, email')
      .or(`username.eq.${username},email.eq.${email}`);

    if (checkError) {
      console.error('Error checking existing user:', checkError);
      return { error: 'Database error during registration check.' };
    }

    if (existingUser && existingUser.length > 0) {
      const match = existingUser[0];
      if (match.username === username) {
        return { error: 'Username is already taken.' };
      }
      if (match.email === email) {
        return { error: 'Email is already registered.' };
      }
    }

    // 6. Hash password securely using bcryptjs
    const salt = bcrypt.genSaltSync(10);
    const hashedPassword = bcrypt.hashSync(password, salt);

    // 7. Insert new account into UserAcc with 'Pending' status awaiting admin review
    const { error: insertError } = await supabase
      .from('UserAcc')
      .insert([
        {
          username,
          email,
          password: hashedPassword,
          role: 'Staff',
          status: 'Pending'
        }
      ]);

    if (insertError) {
      console.error('Insert error:', insertError);
      return { error: `Registration failed: ${insertError.message}` };
    }

  } catch (err: any) {
    console.error('Unexpected error in registerAction:', err);
    return { error: 'An unexpected error occurred during registration.' };
  }

  // Redirect to login page with success notification indicator
  redirect('/login?registered=true');
}