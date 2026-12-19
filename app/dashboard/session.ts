// app/dashboard/session.ts
import crypto from 'crypto';

export const SESSION_IDLE_TIMEOUT_SECONDS = 30 * 60;
export const SESSION_IDLE_TIMEOUT_MS = SESSION_IDLE_TIMEOUT_SECONDS * 1000;

export const SESSION_COOKIE_NAME = 'sproutly_session';
export const DEVICE_COOKIE_NAME = 'sproutly_connected_device';
export const LEGACY_LAST_ACTIVE_COOKIE = 'sproutly_last_active';

export const DEVICE_ID_REGEX = /^[A-Za-z0-9_-]{3,64}$/;

export interface Esp32DeviceCookieData {
  deviceId: string;
  name: string;
  apSsid: string;
  portalIp: string;
  wifiSsid?: string | null;
  status: 'Captive Portal Active' | 'Online' | 'Offline';
  lastSeen?: string | null;
  source: 'wifimanager-portal' | 'realtime-presence';
}

export interface SessionPayload {
  version: 1;
  accId: number;
  username: string;
  lastActiveMs: number;
}

interface DeviceCookiePayload {
  version: 1;
  accId: number;
  device: Esp32DeviceCookieData;
}

function getSessionSecret(): Buffer {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      'Missing or weak SESSION_SECRET environment variable (minimum 32 characters).'
    );
  }
  return Buffer.from(secret, 'utf8');
}

function signPayload<T>(payload: T): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyPayload<T>(token?: string): T | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  const [body, sig] = parts;
  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function getCookieOptions(maxAge = SESSION_IDLE_TIMEOUT_SECONDS) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  };
}

export function createSessionToken(params: {
  accId: number;
  username: string;
  lastActiveMs?: number;
}): string {
  const payload: SessionPayload = {
    version: 1,
    accId: params.accId,
    username: params.username,
    lastActiveMs: params.lastActiveMs ?? Date.now(),
  };
  return signPayload(payload);
}

export function decodeVerifiedSessionIgnoringExpiry(token?: string): SessionPayload | null {
  const parsed = verifyPayload<SessionPayload>(token);
  if (
    !parsed ||
    parsed.version !== 1 ||
    !Number.isSafeInteger(parsed.accId) ||
    parsed.accId <= 0 ||
    typeof parsed.username !== 'string' ||
    !parsed.username.trim() ||
    !Number.isFinite(parsed.lastActiveMs)
  ) {
    return null;
  }
  return parsed;
}

export function isSessionExpired(session: SessionPayload): boolean {
  const age = Date.now() - session.lastActiveMs;
  return age > SESSION_IDLE_TIMEOUT_MS || age < -60_000;
}

export function verifySessionToken(token?: string): SessionPayload | null {
  const session = decodeVerifiedSessionIgnoringExpiry(token);
  if (!session || isSessionExpired(session)) return null;
  return session;
}

export function createDeviceToken(accId: number, device: Esp32DeviceCookieData): string {
  const payload: DeviceCookiePayload = {
    version: 1,
    accId,
    device,
  };
  return signPayload(payload);
}

export function verifyDeviceToken(
  token: string | undefined,
  expectedAccId: number
): Esp32DeviceCookieData | null {
  const parsed = verifyPayload<DeviceCookiePayload>(token);
  if (
    !parsed ||
    parsed.version !== 1 ||
    parsed.accId !== expectedAccId ||
    !parsed.device ||
    typeof parsed.device.deviceId !== 'string' ||
    !DEVICE_ID_REGEX.test(parsed.device.deviceId)
  ) {
    return null;
  }
  return parsed.device;
}

export function sanitizeImageUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Allow safe relative paths (reject protocol-relative "//")
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  // Allow raster base64 data URLs only (explicitly excludes image/svg+xml)
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }

  return null;
}