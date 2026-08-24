import { beforeAll, describe, expect, it } from 'vitest';
import { hashAccessKey } from '../src/lib/server/access-key';
import { resetEnvCacheForTests } from '../src/lib/server/env';
import { createSessionToken, verifySessionToken } from '../src/lib/server/session';

beforeAll(async () => {
  process.env.SESSION_SECRET = 'session-secret-for-tests-with-more-than-thirty-two-characters';
  process.env.APP_ACCESS_KEY_HASH = await hashAccessKey('test-access-key', Buffer.alloc(16, 1));
  process.env.APP_URL = 'http://localhost:4000';
  process.env.STORAGE_PROVIDER = 'google-drive';
  process.env.DATABASE_URL = 'postgresql://test:test@example.test/work_capture';
  process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 2).toString('base64');
  process.env.GOOGLE_CLIENT_ID = 'test-client-id';
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
  process.env.GOOGLE_REDIRECT_URI = 'http://localhost:4000/api/auth/google/callback';
  process.env.NODE_ENV = 'test';
  resetEnvCacheForTests();
});

describe('stateless session verification', () => {
  it('accepts a valid signed session and rejects tampering', () => {
    const now = Date.UTC(2026, 7, 24);
    const token = createSessionToken(now);
    expect(verifySessionToken(token, now + 1000)?.authenticated).toBe(true);
    expect(verifySessionToken(`${token.slice(0, -1)}x`, now + 1000)).toBeNull();
  });

  it('rejects an expired session', () => {
    const now = Date.UTC(2026, 7, 24);
    const token = createSessionToken(now);
    expect(verifySessionToken(token, now + 8 * 24 * 60 * 60 * 1000)).toBeNull();
  });
});
