// app/dashboard/audit-log/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';

const getSupabase = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase server configuration.');
  }
  return createClient(supabaseUrl, supabaseKey);
};

const roleColors: Record<string, string> = {
  admin: 'bg-purple-100 text-purple-700',
  administrator: 'bg-purple-100 text-purple-700',
  staff: 'bg-emerald-100 text-emerald-700',
  default: 'bg-gray-100 text-gray-700',
};

const normalizeRoleKey = (role: string) => {
  const lower = role.trim().toLowerCase();
  return lower === 'administrator' ? 'admin' : lower;
};

export async function fetchAuditLogsAction() {
  try {
    const supabase = getSupabase();

    // Fetch Audit table and embed UserAcc details including 'profile'
    const { data: auditData, error: auditError } = await supabase
      .from('Audit')
      .select(`
        AudID,
        created_at,
        desc,
        AccID,
        UserAcc (
          username,
          email,
          role,
          profile
        )
      `)
      .order('created_at', { ascending: false });

    if (auditError || !auditData) {
      console.error('Error fetching Audit table:', auditError);
      return { success: false, logs: [] };
    }

    const formattedLogs = auditData.map((log: any) => {
      const dateObj = new Date(log.created_at);
      const timeStr = isNaN(dateObj.getTime())
        ? String(log.created_at || '')
        : dateObj.toLocaleDateString('en-US', {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
          }) +
          ' · ' +
          dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const username = log.UserAcc?.username || `User ID: ${log.AccID ?? 'Unknown'}`;
      const email = log.UserAcc?.email || 'N/A';
      const role = log.UserAcc?.role || 'User';
      const profile = log.UserAcc?.profile || null;

      const initials = String(username)
        .split(' ')
        .filter(Boolean)
        .map((n: string) => n[0])
        .join('')
        .substring(0, 2)
        .toUpperCase() || 'US';

      const roleKey = normalizeRoleKey(String(role));
      const avatarBg = roleColors[roleKey] || roleColors['default'];

      let category = 'System Event';
      if (log.desc) {
        const descLower = String(log.desc).toLowerCase();
        if (
          descLower.includes('manual') ||
          descLower.includes('turned') ||
          descLower.includes('set to')
        ) {
          category = 'Manual controller';
        } else if (descLower.includes('alert') || descLower.includes('below')) {
          category = 'Alert triggered';
        } else if (descLower.includes('role')) {
          category = 'Role updated';
        } else if (descLower.includes('batch')) {
          category = 'Batch updated';
        }
      }

      return {
        id: log.AudID,
        dateTime: timeStr,
        role: String(role),
        notification: String(log.desc || 'No description'),
        category,
        user: String(username),
        email: String(email),
        profile,
        initials,
        avatarBg,
        rawDate: log.created_at,
      };
    });

    return { success: true, logs: formattedLogs };
  } catch (err) {
    console.error('Unexpected error fetching audit logs:', err);
    return { success: false, logs: [] };
  }
}