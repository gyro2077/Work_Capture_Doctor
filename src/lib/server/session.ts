import type { AstroCookies } from 'astro';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { deleteSession, findSession, upsertSession } from './db';
import { getEnv } from './env';

const SESSION_COOKIE = 'work_capture_session';
const OAUTH_STATE_COOKIE = 'work_capture_oauth_state';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const OAUTH_STATE_TTL_SECONDS = 10 * 60;

export interface Session {
  email: string;
  expiresAt: number;
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: getEnv().NODE_ENV === 'production',
    path: '/',
    maxAge,
  };
}

export function createSession(cookies: AstroCookies, email: string): Session {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
  upsertSession(hash(token), email, expiresAt);
  cookies.set(SESSION_COOKIE, token, cookieOptions(SESSION_TTL_SECONDS));
  return { email: email.toLowerCase(), expiresAt };
}

export function readSession(cookies: AstroCookies): Session | null {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = findSession(hash(token));
  if (!row) {
    cookies.delete(SESSION_COOKIE, { path: '/' });
    return null;
  }
  return { email: row.email, expiresAt: row.expires_at };
}

export function destroySession(cookies: AstroCookies): void {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (token) deleteSession(hash(token));
  cookies.delete(SESSION_COOKIE, { path: '/' });
}

function stateSignature(state: string): string {
  return createHmac('sha256', getEnv().SESSION_SECRET).update(state).digest('base64url');
}

export function storeOAuthState(cookies: AstroCookies, state: string): void {
  cookies.set(OAUTH_STATE_COOKIE, `${state}.${stateSignature(state)}`, cookieOptions(OAUTH_STATE_TTL_SECONDS));
}

export function consumeOAuthState(cookies: AstroCookies, receivedState: string): boolean {
  const stored = cookies.get(OAUTH_STATE_COOKIE)?.value;
  cookies.delete(OAUTH_STATE_COOKIE, { path: '/' });
  if (!stored) return false;
  const separator = stored.lastIndexOf('.');
  if (separator < 1) return false;
  const state = stored.slice(0, separator);
  const signature = stored.slice(separator + 1);
  const expected = stateSignature(state);
  if (state !== receivedState || signature.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}
