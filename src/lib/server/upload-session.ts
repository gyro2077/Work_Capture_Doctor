import { createHmac, timingSafeEqual } from 'node:crypto';
import { getEnv } from './env';
import { AppError } from './errors';

const UPLOAD_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

export interface UploadSessionPayload {
  version: 1;
  provider: 'google-drive';
  fileId: string;
  name: string;
  mimeType: string;
  size: number;
  category: 'image' | 'file';
  iat: number;
  exp: number;
}

function sign(encoded: string): string {
  return createHmac('sha256', getEnv().SESSION_SECRET)
    .update(`work-capture:upload-session:${encoded}`)
    .digest('base64url');
}

function signaturesMatch(actual: string, expected: string): boolean {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
}

export function createUploadSessionToken(
  input: Omit<UploadSessionPayload, 'version' | 'iat' | 'exp'>,
  now = Date.now(),
): { token: string; expiresAt: string } {
  const issuedAt = Math.floor(now / 1000);
  const payload: UploadSessionPayload = {
    version: 1,
    ...input,
    iat: issuedAt,
    exp: issuedAt + UPLOAD_SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return {
    token: `${encoded}.${sign(encoded)}`,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
  };
}

export function verifyUploadSessionToken(token: string, now = Date.now()): UploadSessionPayload {
  const separator = token.lastIndexOf('.');
  if (separator < 1) {
    throw new AppError('UPLOAD_SESSION_INVALID', 'The upload session is invalid or expired.', 400);
  }
  const encoded = token.slice(0, separator);
  const receivedSignature = token.slice(separator + 1);
  if (!signaturesMatch(receivedSignature, sign(encoded))) {
    throw new AppError('UPLOAD_SESSION_INVALID', 'The upload session is invalid or expired.', 400);
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as UploadSessionPayload;
    const current = Math.floor(now / 1000);
    if (
      payload.version !== 1
      || payload.provider !== 'google-drive'
      || typeof payload.fileId !== 'string'
      || typeof payload.name !== 'string'
      || typeof payload.mimeType !== 'string'
      || !Number.isSafeInteger(payload.size)
      || !['image', 'file'].includes(payload.category)
      || !Number.isInteger(payload.iat)
      || !Number.isInteger(payload.exp)
      || payload.iat > current + 60
      || payload.exp <= current
    ) {
      throw new Error('invalid payload');
    }
    return payload;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('UPLOAD_SESSION_INVALID', 'The upload session is invalid or expired.', 400);
  }
}
