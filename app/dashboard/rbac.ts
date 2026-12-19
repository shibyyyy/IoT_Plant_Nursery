// app/dashboard/rbac.ts
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { SESSION_COOKIE_NAME, verifySessionToken } from './session';

export interface AuthenticatedUser {
  AccID: number;
  SettingID: number | null;
  username: string;
  email: string | null;
  role: string;
  status: string;
  profile: string | null;
}

export type AuthCheckResult =
  | { authorized: true; user: AuthenticatedUser; error?: undefined }
  | { authorized: false; user?: undefined; error: string };

export const getSupabaseAdmin = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase server configuration.');
  }
  return createClient(supabaseUrl, supabaseKey);
};

export const isAdminRole = (role?: string | null) => {
  const normalized = (role || '').trim().toLowerCase();
  return normalized === 'administrator' || normalized === 'admin';
};

export const isDeactivatedStatus = (status?: string | null) => {
  const normalized = (status || 'Active').trim().toLowerCase();
  return normalized === 'deactivated' || normalized === 'inactive';
};

export async function requireAuthenticatedUser(): Promise<AuthCheckResult> {
  const cookieStore = await cookies();
  const session = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);

  if (!session) {
    return { authorized: false, error: 'Unauthorized or session expired: Please log in again.' };
  }

  const supabase = getSupabaseAdmin();
  const { data: user, error } = await supabase
    .from('UserAcc')
    .select('AccID, SettingID, username, email, role, status, profile')
    .eq('AccID', session.accId)
    .maybeSingle();

  if (error || !user) {
    return { authorized: false, error: 'Account not found.' };
  }

  if (isDeactivatedStatus(user.status)) {
    return { authorized: false, error: 'Your account is deactivated.' };
  }

  return {
    authorized: true,
    user: {
      AccID: user.AccID,
      SettingID: user.SettingID ?? null,
      username: user.username,
      email: user.email ?? null,
      role: user.role || 'Staff',
      status: user.status || 'Active',
      profile: user.profile ?? null,
    },
  };
}

export async function requireAdmin(): Promise<AuthCheckResult> {
  const auth = await requireAuthenticatedUser();
  if (!auth.authorized) {
    return auth;
  }

  if (!isAdminRole(auth.user.role)) {
    return { authorized: false, error: 'Administrator access required.' };
  }

  return auth;
}