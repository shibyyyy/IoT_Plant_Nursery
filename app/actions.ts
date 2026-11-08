// app/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  // Use service role key if available for administrative seeding, or fallback key
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
  return createClient(supabaseUrl, supabaseKey);
};

export async function createDefaultAdminAction() {
  try {
    const supabase = getSupabase();
    const salt = bcrypt.genSaltSync(10);
    const hashedPassword = bcrypt.hashSync('admin123', salt);

    const { data: existingUser } = await supabase
      .from('UserAcc')
      .select('*')
      .eq('username', 'admin')
      .single();

    if (existingUser) {
      return { success: false, message: 'Admin account already exists in UserAcc!' };
    }

    const { error } = await supabase
      .from('UserAcc')
      .insert([
        {
          username: 'admin',
          email: 'admin@sproutly.com',
          password: hashedPassword,
          role: 'Administrator',
          status: 'Active'
        }
      ]);

    if (error) {
      return { success: false, message: `Error: ${error.message}` };
    }

    return { success: true, message: 'Success! Admin account created (Username: admin | Password: admin123)' };
  } catch (err: any) {
    return { success: false, message: `Unexpected error: ${err.message || err}` };
  }
}

export async function createDefaultStaffAction() {
  try {
    const supabase = getSupabase();
    const salt = bcrypt.genSaltSync(10);
    const hashedPassword = bcrypt.hashSync('staff123', salt);

    const { data: existingUser } = await supabase
      .from('UserAcc')
      .select('*')
      .eq('username', 'staff')
      .single();

    if (existingUser) {
      return { success: false, message: 'Staff account already exists in UserAcc!' };
    }

    const { error } = await supabase
      .from('UserAcc')
      .insert([
        {
          username: 'staff',
          email: 'staff@sproutly.com',
          password: hashedPassword,
          role: 'Staff',
          status: 'Active'
        }
      ]);

    if (error) {
      return { success: false, message: `Error: ${error.message}` };
    }

    return { success: true, message: 'Success! Staff account created (Username: staff | Password: staff123)' };
  } catch (err: any) {
    return { success: false, message: `Unexpected error: ${err.message || err}` };
  }
}