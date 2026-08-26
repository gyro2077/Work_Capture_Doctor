import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/lib/server/env';

const valid = {
  SESSION_SECRET: 'a-session-secret-with-at-least-32-characters',
  APP_ACCESS_KEY_HASH: `scrypt$16384$8$1$${Buffer.alloc(16).toString('base64url')}$${Buffer.alloc(64).toString('base64url')}`,
  APP_URL: 'http://localhost:4000',
  STORAGE_PROVIDER: 'google-drive',
  DATABASE_URL: 'postgresql://user:password@example.test/work_capture',
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  GOOGLE_CLIENT_ID: 'test-client-id',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:4000/api/auth/google/callback',
  GOOGLE_DRIVE_ROOT_FOLDER: 'Work Capture',
  SMALL_UPLOAD_MAX_BYTES: '4000000',
  MAX_FILE_SIZE_BYTES: '5368709120',
  UPLOAD_CHUNK_SIZE: '8388608',
  MAX_CONCURRENT_UPLOADS: '2',
  MAX_UPLOAD_RETRIES: '3',
  PORT: '4000',
  NODE_ENV: 'test',
};

describe('environment validation', () => {
  it('parses a complete environment without an email allow-list', () => {
    const env = parseEnv(valid);
    expect(env.PORT).toBe(4000);
    expect(env.STORAGE_PROVIDER).toBe('google-drive');
    expect(env.SMALL_UPLOAD_MAX_BYTES).toBe(4_000_000);
    expect(env.UPLOAD_CHUNK_SIZE).toBe(8_388_608);
  });

  it('fails clearly when a required secret is missing', () => {
    expect(() => parseEnv({ ...valid, GOOGLE_CLIENT_SECRET: undefined }))
      .toThrow(/GOOGLE_CLIENT_SECRET/);
  });

  it('rejects an incorrect callback path or origin', () => {
    expect(() => parseEnv({ ...valid, GOOGLE_REDIRECT_URI: 'http://localhost:4000/wrong' }))
      .toThrow(/GOOGLE_REDIRECT_URI/);
    expect(() => parseEnv({ ...valid, GOOGLE_REDIRECT_URI: 'https://example.test/api/auth/google/callback' }))
      .toThrow(/GOOGLE_REDIRECT_URI/);
  });

  it('rejects a Drive chunk size that is not a multiple of 256 KiB', () => {
    expect(() => parseEnv({ ...valid, UPLOAD_CHUNK_SIZE: '1000000' }))
      .toThrow(/UPLOAD_CHUNK_SIZE/);
  });
});
