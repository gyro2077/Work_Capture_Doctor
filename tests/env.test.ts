import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/lib/server/env';

const valid = {
  GOOGLE_CLIENT_ID: 'test-client-id',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:4000/api/auth/google/callback',
  ALLOWED_GOOGLE_EMAIL: 'owner@example.com',
  SESSION_SECRET: 'a-session-secret-with-at-least-32-characters',
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  GOOGLE_DRIVE_ROOT_FOLDER: 'Work Capture',
  PORT: '4000',
  NODE_ENV: 'test',
};

describe('environment validation', () => {
  it('parses a complete environment', () => {
    const env = parseEnv(valid);
    expect(env.PORT).toBe(4000);
    expect(env.ALLOWED_GOOGLE_EMAIL).toBe('owner@example.com');
  });

  it('fails clearly when a required secret is missing', () => {
    expect(() => parseEnv({ ...valid, GOOGLE_CLIENT_SECRET: undefined }))
      .toThrow(/GOOGLE_CLIENT_SECRET/);
  });

  it('rejects an incorrect callback path', () => {
    expect(() => parseEnv({ ...valid, GOOGLE_REDIRECT_URI: 'http://localhost:4000/wrong' }))
      .toThrow(/GOOGLE_REDIRECT_URI/);
  });
});
