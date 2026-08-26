import { beforeEach, describe, expect, it } from 'vitest';
import { hashAccessKey } from '../src/lib/server/access-key';
import { resetEnvCacheForTests } from '../src/lib/server/env';
import { createUploadSessionToken, verifyUploadSessionToken } from '../src/lib/server/upload-session';

beforeEach(async () => {
  process.env.SESSION_SECRET = 'upload-session-test-secret-with-more-than-thirty-two-characters';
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

describe('signed upload session', () => {
  const input = {
    provider: 'google-drive' as const,
    fileId: '1GeneratedDriveFileId_12345',
    name: 'report.pdf',
    mimeType: 'application/pdf',
    size: 42,
    category: 'file' as const,
  };

  it('round-trips provider metadata without provider credentials', () => {
    const created = createUploadSessionToken(input, Date.UTC(2026, 7, 25));
    expect(verifyUploadSessionToken(created.token, Date.UTC(2026, 7, 25) + 1000)).toMatchObject(input);
    expect(created.token).not.toContain(process.env.GOOGLE_CLIENT_SECRET as string);
  });

  it('rejects tampering and expiration', () => {
    const created = createUploadSessionToken(input, Date.UTC(2026, 7, 25));
    expect(() => verifyUploadSessionToken(`${created.token}x`, Date.UTC(2026, 7, 25))).toThrow(/invalid or expired/);
    expect(() => verifyUploadSessionToken(created.token, Date.UTC(2026, 8, 2))).toThrow(/invalid or expired/);
  });
});
