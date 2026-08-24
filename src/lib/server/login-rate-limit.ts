import { createHash } from 'node:crypto';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;
const attempts = new Map<string, { count: number; resetAt: number }>();

function keyFor(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const value = forwarded || request.headers.get('x-real-ip') || 'local';
  return createHash('sha256').update(value).digest('hex');
}

export function loginRateLimitStatus(request: Request, now = Date.now()): {
  allowed: boolean;
  retryAfter: number;
} {
  const key = keyFor(request);
  const current = attempts.get(key);
  if (!current || current.resetAt <= now) {
    if (current) attempts.delete(key);
    return { allowed: true, retryAfter: 0 };
  }
  return {
    allowed: current.count < MAX_FAILURES,
    retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
  };
}

export function recordLoginFailure(request: Request, now = Date.now()): void {
  const key = keyFor(request);
  const current = attempts.get(key);
  if (!current || current.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  current.count += 1;
}

export function clearLoginFailures(request: Request): void {
  attempts.delete(keyFor(request));
}
