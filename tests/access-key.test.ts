import { describe, expect, it } from 'vitest';
import { hashAccessKey, verifyAccessKey } from '../src/lib/server/access-key';

describe('access key verification', () => {
  it('verifies the correct key and rejects another key', async () => {
    const encoded = await hashAccessKey('correct horse battery staple', Buffer.alloc(16, 7));
    await expect(verifyAccessKey('correct horse battery staple', encoded)).resolves.toBe(true);
    await expect(verifyAccessKey('wrong key', encoded)).resolves.toBe(false);
  });

  it('rejects malformed hashes without throwing', async () => {
    await expect(verifyAccessKey('anything', 'not-a-scrypt-hash')).resolves.toBe(false);
  });
});
