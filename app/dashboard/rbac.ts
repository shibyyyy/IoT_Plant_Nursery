// app/dashboard/rbac.ts
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

export interface AuthenticatedUser {
  AccID: number;
  username: string;
  email: string | null;
  role: string;
  status: string;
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
  const username = cookieStore.get('sproutly_session')?.value?.trim();
  const lastActiveRaw = cookieStore.get('sproutly_last_active')?.value;

  if (!username) {
    return { authorized: false, error: 'Unauthorized: Please log in.' };
  }

  const lastActiveMs = Number(lastActiveRaw);
  if (!Number.isFinite(lastActiveMs) || Date.now() - lastActiveMs > SESSION_IDLE_TIMEOUT_MS) {
    return { authorized: false, error: 'Session expired: Please log in again.' };
  }

  const supabase = getSupabaseAdmin();
  const { data: user, error } = await supabase
    .from('UserAcc')
    .select('AccID, username, email, role, status')
    .ilike('username', username)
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
      username: user.username,
      email: user.email ?? null,
      role: user.role || 'Staff',
      status: user.status || 'Active',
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