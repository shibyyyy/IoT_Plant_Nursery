// app/dashboard/audit-log/actions.ts
'use server';

import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
const supabase = createClient(supabaseUrl, supabaseKey);

const roleColors: Record<string, string> = {
  'admin': 'bg-purple-100 text-purple-700',
  'staff': 'bg-emerald-100 text-emerald-700',
  'default': 'bg-gray-100 text-gray-700'
};

export async function fetchAuditLogsAction() {
  try {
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
        ? log.created_at
        : dateObj.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) +
          ' · ' +
          dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const username = log.UserAcc?.username || `User ID: ${log.AccID || 'Unknown'}`;
      const email = log.UserAcc?.email || 'N/A';
      const role = log.UserAcc?.role || 'User';
      const profile = log.UserAcc?.profile || null; // <--- profile image data or URL
      
      const initials = username
        .split(' ')
        .map((n: string) => n[0])
        .join('')
        .substring(0, 2)
        .toUpperCase();

      const avatarBg = roleColors[role.toLowerCase()] || roleColors['default'];

      let category = 'System Event';
      if (log.desc) {
         const descLower = String(log.desc).toLowerCase();
         if (descLower.includes('manual') || descLower.includes('turned') || descLower.includes('set to')) category = 'Manual controller';
         else if (descLower.includes('alert') || descLower.includes('below')) category = 'Alert triggered';
         else if (descLower.includes('role')) category = 'Role updated';
         else if (descLower.includes('batch')) category = 'Batch updated';
      }

      return {
        id: log.AudID,
        dateTime: timeStr,
        role: role,
        notification: String(log.desc || 'No description'),
        category: category,
        user: username,
        email: email,
        profile: profile, // <--- added profile field
        initials: initials,
        avatarBg: avatarBg,
        rawDate: log.created_at
      };
    });

    return { success: true, logs: formattedLogs };
  } catch (err) {
    console.error('Unexpected error fetching audit logs:', err);
    return { success: false, logs: [] };
  }
}