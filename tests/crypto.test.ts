import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from '../src/lib/server/crypto';

describe('AES-256-GCM secret encryption', () => {
  it('round-trips without storing plaintext', () => {
    const key = randomBytes(32).toString('base64');
    const secret = 'refresh-token-for-test-only';
    const encrypted = encryptSecret(secret, key);
    expect(encrypted.ciphertext).not.toContain(secret);
    expect(decryptSecret(encrypted, key)).toBe(secret);
  });

  it('rejects tampered authenticated data', () => {
    const key = randomBytes(32).toString('base64');
    const encrypted = encryptSecret('refresh-token-for-test-only', key);
    encrypted.authTag = Buffer.from('invalid-auth-tag').toString('base64');
    expect(() => decryptSecret(encrypted, key)).toThrow();
  });
});
