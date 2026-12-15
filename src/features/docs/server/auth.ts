import crypto from 'node:crypto';
import type { DocsAdminRole, DocsAdminSession } from '../types';

export const DOCS_SESSION_COOKIE = 'ab_docs_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

function getSessionSecret(): string {
  return (
    process.env.DOCS_SESSION_SECRET ||
    process.env.SESSION_SECRET ||
    'aparajeyo-bangla-docs-dev-secret-change-in-prod'
  );
}

function getConfiguredKeys(): { superAdminKey: string; adminKey: string } {
  return {
    superAdminKey: process.env.DOCS_SUPER_ADMIN_KEY || 'aparajeyo-super-admin',
    adminKey: process.env.DOCS_ADMIN_KEY || 'aparajeyo-admin',
  };
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyAdminCredentials(
  passcode: string,
  usernameInput?: string
): { username: string; role: DocsAdminRole } | null {
  const trimmed = passcode.trim();
  if (!trimmed) return null;
  const { superAdminKey, adminKey } = getConfiguredKeys();

  if (safeEqual(trimmed, superAdminKey)) {
    return {
      username: usernameInput?.trim() || 'Super Admin',
      role: 'super_admin',
    };
  }
  if (safeEqual(trimmed, adminKey)) {
    return {
      username: usernameInput?.trim() || 'Admin',
      role: 'admin',
    };
  }
  return null;
}

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
}

export function createSessionToken(username: string, role: DocsAdminRole): {
  token: string;
  session: DocsAdminSession;
} {
  const session: DocsAdminSession = {
    username,
    role,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  };
  const payloadB64 = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64);
  return {
    token: `${payloadB64}.${sig}`,
    session,
  };
}

export function verifySessionToken(token: string | undefined | null): DocsAdminSession | null {
  if (!token || !token.includes('.')) return null;
  const [payloadB64, sig] = token.split('.');
  if (!payloadB64 || !sig) return null;

  const expectedSig = signPayload(payloadB64);
  if (!safeEqual(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as DocsAdminSession;
    if (!parsed.role || !parsed.expiresAt) return null;
    if (Date.parse(parsed.expiresAt) <= Date.now()) return null;
    if (parsed.role !== 'admin' && parsed.role !== 'super_admin') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookieFromHeader(
  cookieHeader: string | null | undefined,
  name: string
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function getAdminSessionFromRequest(request: Request): DocsAdminSession | null {
  const cookieHeader = request.headers.get('cookie');
  const token = parseCookieFromHeader(cookieHeader, DOCS_SESSION_COOKIE);
  return verifySessionToken(token);
}
