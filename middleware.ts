// middleware.ts
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const SESSION_COOKIE_NAME = 'sproutly_session';
const LEGACY_LAST_ACTIVE_COOKIE = 'sproutly_last_active';
const DEVICE_COOKIE_NAME = 'sproutly_connected_device';
const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const ADMIN_ONLY_PATHS = ['/dashboard/user-roles', '/dashboard/audit-log'];
const ADMIN_ROLES = ['admin', 'administrator'];
const BLOCKED_STATUSES = ['deactivated', 'inactive', 'pending', 'rejected', 'deleted'];

interface VerifiedSession {
  accId: number;
  username: string;
}

interface SessionVerifyResult {
  valid: boolean;
  session?: VerifiedSession;
  reason?: 'invalid' | 'expired' | 'config';
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function base64UrlToUint8Array(input: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(input.length / 4) * 4, '=');

  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function clearAuthCookies(response: NextResponse) {
  const expiredOpts = {
    value: '',
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  };
  response.cookies.set({ name: SESSION_COOKIE_NAME, ...expiredOpts });
  response.cookies.set({ name: LEGACY_LAST_ACTIVE_COOKIE, ...expiredOpts });
  response.cookies.set({ name: DEVICE_COOKIE_NAME, ...expiredOpts });
}

async function verifySessionToken(rawToken: string): Promise<SessionVerifyResult> {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    console.error('[middleware] Missing or weak SESSION_SECRET environment variable (minimum 32 characters).');
    return { valid: false, reason: 'config' };
  }

  const parts = rawToken.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: 'invalid' };
  }

  const [body, sig] = parts;
  const sigBytes = base64UrlToUint8Array(sig);
  const payloadBytes = base64UrlToUint8Array(body);
  if (!sigBytes || sigBytes.byteLength !== 32 || !payloadBytes) {
    return { valid: false, reason: 'invalid' };
  }

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      textEncoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );

    const isSigValid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      textEncoder.encode(body)
    );

    if (!isSigValid) {
      return { valid: false, reason: 'invalid' };
    }

    const parsed = JSON.parse(textDecoder.decode(payloadBytes));
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.version !== 1 ||
      typeof parsed.accId !== 'number' ||
      !Number.isSafeInteger(parsed.accId) ||
      parsed.accId <= 0 ||
      typeof parsed.username !== 'string' ||
      !parsed.username.trim() ||
      typeof parsed.lastActiveMs !== 'number' ||
      !Number.isFinite(parsed.lastActiveMs)
    ) {
      return { valid: false, reason: 'invalid' };
    }

    const age = Date.now() - parsed.lastActiveMs;
    if (age > SESSION_IDLE_TIMEOUT_MS || age < -60_000) {
      return { valid: false, reason: 'expired' };
    }

    return {
      valid: true,
      session: { accId: parsed.accId, username: parsed.username.trim() },
    };
  } catch {
    return { valid: false, reason: 'invalid' };
  }
}

export async function middleware(request: NextRequest) {
  // Allow Server Action RPC calls to pass through so they return a valid Flight payload.
  // Every Server Action must enforce its own auth, active-account, and role checks.
  if (request.headers.get('next-action')) {
    return NextResponse.next();
  }

  const { pathname } = new URL(request.url);
  const isAdminRoute = ADMIN_ONLY_PATHS.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );

  if (pathname.startsWith('/dashboard')) {
    const rawToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!rawToken) {
      return NextResponse.redirect(new URL('/', request.url));
    }

    const verification = await verifySessionToken(rawToken);
    if (!verification.valid || !verification.session) {
      const target = verification.reason === 'expired' ? '/?expired=1' : '/';
      const redirectResponse = NextResponse.redirect(new URL(target, request.url));
      clearAuthCookies(redirectResponse);
      return redirectResponse;
    }

    const session = verification.session;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      console.error('[middleware] Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
      return NextResponse.redirect(new URL('/', request.url));
    }

    try {
      const headers: Record<string, string> = {
        apikey: supabaseKey,
      };
      // Only legacy JWT keys (service_role) belong in Authorization: Bearer
      if (supabaseKey.startsWith('eyJ')) {
        headers.Authorization = `Bearer ${supabaseKey}`;
      }

      const res = await fetch(
        `${supabaseUrl}/rest/v1/UserAcc?AccID=eq.${encodeURIComponent(
          String(session.accId)
        )}&select=AccID,status,role&limit=1`,
        {
          headers,
          cache: 'no-store',
        }
      );

      if (!res.ok) {
        console.error(
          `[middleware] UserAcc lookup failed for ${pathname}: HTTP ${res.status}`,
          await res.text()
        );
        return NextResponse.redirect(new URL('/', request.url));
      }

      const rows = await res.json();
      const user = Array.isArray(rows) ? rows[0] : null;
      const statusLower = (
        typeof user?.status === 'string' && user.status.trim() ? user.status.trim() : 'active'
      ).toLowerCase();

      if (!user || BLOCKED_STATUSES.includes(statusLower)) {
        const redirectResponse = NextResponse.redirect(new URL('/', request.url));
        clearAuthCookies(redirectResponse);
        return redirectResponse;
      }

      const roleLower = (typeof user?.role === 'string' ? user.role : '').trim().toLowerCase();
      if (isAdminRoute && !ADMIN_ROLES.includes(roleLower)) {
        console.warn(
          `[middleware] Blocked ${pathname} for AccID=${session.accId} (role="${user?.role}")`
        );
        return NextResponse.redirect(new URL('/dashboard', request.url));
      }
    } catch (err) {
      console.error(`[middleware] Error checking access for ${pathname}:`, err);
      return NextResponse.redirect(new URL('/', request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/dashboard/:path*'],
};