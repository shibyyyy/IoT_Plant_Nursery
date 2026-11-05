// app/dashboard/settings/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
  return createClient(supabaseUrl, supabaseKey);
};

async function getLoggedInAccID(): Promise<number | null> {
  try {
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;
    if (!sessionUsername) return null;

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('UserAcc')
      .select('AccID, SettingID')
      .eq('username', sessionUsername)
      .maybeSingle();

    if (error || !data) return null;
    return data.AccID;
  } catch (err) {
    console.error('Error resolving session AccID:', err);
    return null;
  }
}

export async function fetchUserSettingsAction() {
  try {
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;
    if (!sessionUsername) return { success: false };

    const supabase = getSupabase();

    const { data: userAcc, error: userError } = await supabase
      .from('UserAcc')
      .select('SettingID')
      .eq('username', sessionUsername)
      .maybeSingle();

    if (userError || !userAcc || !userAcc.SettingID) {
      return { 
        success: true, 
        settings: { readStyle: 'Statistical', notTemp: true, notSoil: true, notRain: true, notTank: true } 
      };
    }

    const { data: settings, error: settingsError } = await supabase
      .from('UserSettings')
      .select('*')
      .eq('SettingID', userAcc.SettingID)
      .maybeSingle();

    if (settingsError || !settings) {
      return { 
        success: true, 
        settings: { readStyle: 'Statistical', notTemp: true, notSoil: true, notRain: true, notTank: true } 
      };
    }

    return { success: true, settings };
  } catch (err) {
    console.error('Error fetching user settings:', err);
    return { success: false };
  }
}

export async function updateUserSettingsAction(fields: { readStyle?: string; notTemp?: boolean; notSoil?: boolean; notRain?: boolean; notTank?: boolean }) {
  try {
    const cookieStore = await cookies();
    const sessionUsername = cookieStore.get('sproutly_session')?.value;
    if (!sessionUsername) return { success: false, error: 'Not authenticated' };

    const supabase = getSupabase();

    // 1. Get UserAcc and existing SettingID
    const { data: userAcc, error: userError } = await supabase
      .from('UserAcc')
      .select('AccID, SettingID')
      .eq('username', sessionUsername)
      .maybeSingle();

    if (userError || !userAcc) return { success: false, error: 'User not found' };

    let settingId = userAcc.SettingID;

    if (!settingId) {
      // Create new UserSettings row if none linked yet
      const { data: newSetting, error: insertError } = await supabase
        .from('UserSettings')
        .insert([{ readStyle: 'Statistical', notTemp: true, notSoil: true, notRain: true, notTank: true, ...fields }])
        .select('SettingID')
        .single();

      if (insertError || !newSetting) return { success: false, error: 'Failed to create settings' };

      settingId = newSetting.SettingID;

      // Link SettingID back to UserAcc
      await supabase
        .from('UserAcc')
        .update({ SettingID: settingId })
        .eq('AccID', userAcc.AccID);
    } else {
      // Update existing UserSettings row
      const { error: updateError } = await supabase
        .from('UserSettings')
        .update(fields)
        .eq('SettingID', settingId);

      if (updateError) return { success: false, error: updateError.message };
    }

    revalidatePath('/dashboard/settings');
    return { success: true };
  } catch (err: any) {
    console.error('Error updating user settings:', err);
    return { success: false, error: err.message };
  }
}