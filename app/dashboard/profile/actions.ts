// app/dashboard/profile/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';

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
      .select('username, email, profile, role')
      .eq('username', sessionUsername)
      .single();

    if (error || !data) {
      return { error: 'Failed to load profile data.' };
    }

    return { data };
  } catch (err) {
    return { error: 'An unexpected error occurred.' };
  }
}

export async function checkUsernameExistsAction(username: string) {
  try {
    const cookieStore = await cookies();
    const currentSessionUsername = cookieStore.get('sproutly_session')?.value;
    const supabase = getSupabase();

    const { data } = await supabase
      .from('UserAcc')
      .select('username')
      .eq('username', username)
      .maybeSingle();

    if (data && username !== currentSessionUsername) {
      return { exists: true };
    }
    return { exists: false };
  } catch (err) {
    return { exists: false };
  }
}

export async function checkEmailExistsAction(email: string) {
  try {
    const cookieStore = await cookies();
    const currentSessionUsername = cookieStore.get('sproutly_session')?.value;
    const supabase = getSupabase();

    const { data } = await supabase
      .from('UserAcc')
      .select('username, email')
      .eq('email', email)
      .maybeSingle();

    if (data && data.username !== currentSessionUsername) {
      return { exists: true };
    }
    return { exists: false };
  } catch (err) {
    return { exists: false };
  }
}

export async function updateProfileDataAction(newUsername: string, newEmail: string) {
  try {
    const cookieStore = await cookies();
    const currentSessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!currentSessionUsername) {
      return { error: 'Not authenticated' };
    }

    // 1. Validate Username Length (8-12 characters)
    if (newUsername.length < 8 || newUsername.length > 12) {
      return { error: 'Username must be between 8 and 12 characters.' };
    }

    // 2. Validate Strict Email Format with 2-3 letter extension ([a-zA-Z]{2,3})
    const emailRegex = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,3}$/;
    if (!emailRegex.test(newEmail)) {
      return { error: 'Email must be a valid format with a 2-3 letter extension (e.g., .com, .ph, .org).' };
    }

    const supabase = getSupabase();
    
    const { data: currentUser } = await supabase
      .from('UserAcc')
      .select('AccID, username')
      .eq('username', currentSessionUsername)
      .single();

    if (!currentUser) return { error: 'User not found.' };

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
      return { error: 'Failed to update profile in database.' };
    }

    const nowIso = new Date().toISOString();

    await supabase.from('Audit').insert([
      {
        desc: `User '${currentSessionUsername}' updated their personal information (Username: ${newUsername}, Email: ${newEmail})`,
        AccID: currentUser.AccID,
        created_at: nowIso,
      }
    ]);

    await supabase.from('Notification').insert([
      {
        desc: 'Profile updated successfully',
        AccID: currentUser.AccID,
        created_at: nowIso,
        isRead: false,
      }
    ]);

    if (newUsername !== currentSessionUsername) {
      cookieStore.set({
        name: 'sproutly_session',
        value: newUsername,
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 60 * 60 * 24,
      });
    }

    return { success: true };
  } catch (err) {
    return { error: 'An unexpected error occurred.' };
  }
}

export async function updateAvatarAction(profileUrl: string) {
  try {
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;

    if (!sessionUsername) return { error: 'Not authenticated' };

    const supabase = getSupabase();
    const { data: currentUser } = await supabase
      .from('UserAcc')
      .select('AccID')
      .eq('username', sessionUsername)
      .single();

    if (!currentUser) return { error: 'User not found.' };

    const { error } = await supabase
      .from('UserAcc')
      .update({ profile: profileUrl })
      .eq('username', sessionUsername);

    if (error) return { error: 'Failed to update profile picture.' };

    const nowIso = new Date().toISOString();

    await supabase.from('Audit').insert([
      {
        desc: `User '${sessionUsername}' updated their profile picture`,
        AccID: currentUser.AccID,
        created_at: nowIso,
      }
    ]);

    await supabase.from('Notification').insert([
      {
        desc: 'Profile updated successfully',
        AccID: currentUser.AccID,
        created_at: nowIso,
        isRead: false,
      }
    ]);

    return { success: true };
  } catch (err) {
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
      .select('AccID')
      .eq('username', sessionUsername)
      .single();

    if (!currentUser) return { error: 'User not found.' };

    const { error } = await supabase
      .from('UserAcc')
      .update({ profile: null })
      .eq('username', sessionUsername);

    if (error) return { error: 'Failed to remove profile picture.' };

    const nowIso = new Date().toISOString();

    await supabase.from('Audit').insert([
      {
        desc: `User '${sessionUsername}' removed their profile picture`,
        AccID: currentUser.AccID,
        created_at: nowIso,
      }
    ]);

    await supabase.from('Notification').insert([
      {
        desc: 'Profile updated successfully',
        AccID: currentUser.AccID,
        created_at: nowIso,
        isRead: false,
      }
    ]);

    return { success: true };
  } catch (err) {
    return { error: 'An unexpected error occurred.' };
  }
}

export async function changePasswordAction(currentPass: string, newPass: string) {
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
      .select('AccID, password')
      .eq('username', sessionUsername)
      .single();

    if (error || !user) {
      return { error: 'User account not found.' };
    }

    const isMatch = await bcrypt.compare(currentPass, user.password);
    if (!isMatch) {
      return { error: 'Incorrect current password.' };
    }

    const isSameAsOld = await bcrypt.compare(newPass, user.password);
    if (isSameAsOld) {
      return { error: 'New password cannot be the same as your current password.' };
    }

    const hashedPassword = await bcrypt.hash(newPass, 10);

    const { error: updateError } = await supabase
      .from('UserAcc')
      .update({ password: hashedPassword })
      .eq('username', sessionUsername);

    if (updateError) {
      return { error: 'Failed to update password in database.' };
    }

    const nowIso = new Date().toISOString();

    await supabase.from('Audit').insert([
      {
        desc: `User '${sessionUsername}' changed their account password`,
        AccID: user.AccID,
        created_at: nowIso,
      }
    ]);

    await supabase.from('Notification').insert([
      {
        desc: 'Password changed',
        AccID: user.AccID,
        created_at: nowIso,
        isRead: false,
      }
    ]);

    return { success: true };
  } catch (err) {
    return { error: 'An unexpected error occurred.' };
  }
}