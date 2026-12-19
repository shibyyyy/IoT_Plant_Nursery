// app/dashboard/audit-log/actions.ts
'use server';

import { getSupabaseAdmin, requireAdmin } from '../rbac';
import { sanitizeImageUrl } from '../session';

const MAX_AUDIT_ROWS = 200;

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

interface AuditLogPayloadItem {
  id: number;
  dateTime: string;
  role: string;
  notification: string;
  category: string;
  user: string;
  email: string;
  profileKey: string | null;
  initials: string;
  avatarBg: string;
  rawDate: string;
}

interface FetchAuditLogsResult {
  success: boolean;
  logs: AuditLogPayloadItem[];
  profiles: Record<string, string>;
  error: string | null;
}

export async function fetchAuditLogsAction(): Promise<FetchAuditLogsResult> {
  try {
    const auth = await requireAdmin();
    if (!auth.authorized) {
      return {
        success: false,
        logs: [],
        profiles: {},
        error: auth.error || 'Unauthorized.',
      };
    }

    const supabase = getSupabaseAdmin();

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
      .order('created_at', { ascending: false })
      .limit(MAX_AUDIT_ROWS);

    if (auditError || !auditData) {
      console.error(
        'Error fetching Audit table:',
        auditError?.code || auditError?.message || 'No data returned'
      );
      return {
        success: false,
        logs: [],
        profiles: {},
        error: 'Unable to load audit logs.',
      };
    }

    const profiles: Record<string, string> = {};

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
      const safeProfile = sanitizeImageUrl(log.UserAcc?.profile);

      let profileKey: string | null = null;
      if (safeProfile) {
        profileKey =
          log.AccID !== null && log.AccID !== undefined
            ? `acc_${String(log.AccID)}`
            : `row_${String(log.AudID)}`;
        if (!Object.prototype.hasOwnProperty.call(profiles, profileKey)) {
          profiles[profileKey] = safeProfile;
        }
      }

      const initials =
        String(username)
          .split(' ')
          .filter(Boolean)
          .map((n: string) => n[0])
          .join('')
          .substring(0, 2)
          .toUpperCase() || 'US';

      const roleKey = normalizeRoleKey(String(role));
      const avatarBg = Object.prototype.hasOwnProperty.call(roleColors, roleKey)
        ? roleColors[roleKey]
        : roleColors['default'];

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
        profileKey,
        initials,
        avatarBg,
        rawDate: log.created_at,
      };
    });

    return { success: true, logs: formattedLogs, profiles, error: null };
  } catch (err) {
    const reason =
      err && typeof err === 'object'
        ? String(
            (err as { code?: unknown; message?: unknown }).code ||
              (err as { message?: unknown }).message ||
              'Unknown error'
          )
        : 'Unknown error';
    console.error('Unexpected error fetching audit logs:', reason);
    return {
      success: false,
      logs: [],
      profiles: {},
      error: 'Unable to load audit logs.',
    };
  }
}