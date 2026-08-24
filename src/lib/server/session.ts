import type { AstroCookies } from 'astro';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { getEnv } from './env';

const SESSION_COOKIE = 'work_capture_session';
const OAUTH_STATE_COOKIE = 'work_capture_oauth_state';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const OAUTH_STATE_TTL_SECONDS = 10 * 60;

export interface SessionPayload {
  authenticated: true;
  iat: number;
  exp: number;
}

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: import.meta.env.PROD,
    path: '/',
    maxAge,
  };
}

function signature(value: string, purpose: 'session' | 'oauth-state'): string {
  return createHmac('sha256', getEnv().SESSION_SECRET)
    .update(`work-capture:${purpose}:${value}`)
    .digest('base64url');
}

function signaturesMatch(actual: string, expected: string): boolean {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
}

export function createSessionToken(now = Date.now()): string {
  const issuedAt = Math.floor(now / 1000);
  const payload: SessionPayload = {
    authenticated: true,
    iat: issuedAt,
    exp: issuedAt + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encoded}.${signature(encoded, 'session')}`;
}

export function verifySessionToken(token: string, now = Date.now()): SessionPayload | null {
  const separator = token.lastIndexOf('.');
  if (separator < 1) return null;
  const encoded = token.slice(0, separator);
  const receivedSignature = token.slice(separator + 1);
  if (!signaturesMatch(receivedSignature, signature(encoded, 'session'))) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<SessionPayload>;
    const current = Math.floor(now / 1000);
    if (
      payload.authenticated !== true
      || !Number.isInteger(payload.iat)
      || !Number.isInteger(payload.exp)
      || (payload.iat as number) > current + 60
      || (payload.exp as number) <= current
    ) return null;
    return payload as SessionPayload;
  } catch {
    return null;
  }
}

export function createSession(cookies: AstroCookies): SessionPayload {
  const token = createSessionToken();
  cookies.set(SESSION_COOKIE, token, cookieOptions(SESSION_TTL_SECONDS));
  return verifySessionToken(token) as SessionPayload;
}

export function verifySession(cookies: AstroCookies): SessionPayload | null {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = verifySessionToken(token);
  if (!session) cookies.delete(SESSION_COOKIE, { path: '/' });
  return session;
}

export function destroySession(cookies: AstroCookies): void {
  cookies.delete(SESSION_COOKIE, { path: '/' });
}

export function storeOAuthState(cookies: AstroCookies, state: string): void {
  cookies.set(
    OAUTH_STATE_COOKIE,
    `${state}.${signature(state, 'oauth-state')}`,
    cookieOptions(OAUTH_STATE_TTL_SECONDS),
  );
}

export function consumeOAuthState(cookies: AstroCookies, receivedState: string): boolean {
  const stored = cookies.get(OAUTH_STATE_COOKIE)?.value;
  cookies.delete(OAUTH_STATE_COOKIE, { path: '/' });
  if (!stored) return false;
  const separator = stored.lastIndexOf('.');
  if (separator < 1) return false;
  const state = stored.slice(0, separator);
  const receivedSignature = stored.slice(separator + 1);
  return state === receivedState
    && signaturesMatch(receivedSignature, signature(state, 'oauth-state'));
}
