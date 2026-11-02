// app/dashboard/manual-controller/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
const supabase = createClient(supabaseUrl, supabaseKey);

export async function handleModeToggleAction(isManual: boolean, accID: number) {
  try {
    const description = isManual 
      ? 'System switched to Manual control' 
      : 'System switched to Automatic control (Equipment reset to OFF)';

    const { error } = await supabase
      .from('CareAct')
      .insert([
        {
          desc: description,
          AccID: accID,
          created_at: new Date().toISOString(),
        }
      ]);

    if (error) {
      console.error('Error logging mode toggle action:', error);
      return { success: false, error };
    }

    return { success: true };
  } catch (err) {
    console.error('Unexpected error in server action:', err);
    return { success: false, error: err };
  }
}

export async function logCareActivityAction(description: string, accID: number) {
  try {
    const { error } = await supabase
      .from('CareAct')
      .insert([
        {
          desc: description,
          AccID: accID,
          created_at: new Date().toISOString(),
        }
      ]);

    if (error) {
      console.error('Error logging care activity via server action:', error);
      return { success: false, error };
    }

    return { success: true };
  } catch (err) {
    console.error('Unexpected error in server action:', err);
    return { success: false, error: err };
  }
}