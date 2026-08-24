import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { AppError } from './errors';
import { getEnv } from './env';

export interface EncryptedSecret {
  ciphertext: string;
  iv: string;
  authTag: string;
}

function decodeKey(value: string): Buffer {
  const key = /^[a-fA-F0-9]{64}$/.test(value)
    ? Buffer.from(value, 'hex')
    : Buffer.from(value, 'base64');
  if (key.length !== 32) {
    throw new AppError('INTERNAL_ERROR', 'Token encryption key is invalid.', 500);
  }
  return key;
}

export function encryptSecret(secret: string, keyValue = getEnv().TOKEN_ENCRYPTION_KEY): EncryptedSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', decodeKey(keyValue), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
}

export function decryptSecret(encrypted: EncryptedSecret, keyValue = getEnv().TOKEN_ENCRYPTION_KEY): string {
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      decodeKey(keyValue),
      Buffer.from(encrypted.iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(encrypted.authTag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(encrypted.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  } catch (error) {
    throw new AppError('DRIVE_NOT_CONNECTED', 'Stored Google Drive credentials could not be read.', 503, { cause: error });
  }
}
