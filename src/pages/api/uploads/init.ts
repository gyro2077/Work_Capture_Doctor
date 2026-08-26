import type { APIRoute } from 'astro';
import { getEnv } from '../../../lib/server/env';
import { AppError, errorResponse } from '../../../lib/server/errors';
import { logger } from '../../../lib/server/logger';
import { getStorageProvider } from '../../../lib/server/storage';
import { assertFileSize, initializeUploadSchema, sanitizeFilename } from '../../../lib/server/validation';

export const POST: APIRoute = async ({ request }) => {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_INPUT', 'A valid JSON request is required.', 400);
    }
    const parsed = initializeUploadSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid upload metadata.', 400);
    }
    const env = getEnv();
    assertFileSize(parsed.data.size, env.MAX_FILE_SIZE_BYTES);
    const name = sanitizeFilename(parsed.data.filename);
    const upload = await getStorageProvider().initializeUpload({
      name,
      mimeType: parsed.data.mimeType,
      size: parsed.data.size,
      category: parsed.data.mimeType.startsWith('image/') ? 'image' : 'file',
    });
    return Response.json({
      ok: true,
      upload: {
        id: upload.uploadId,
        mode: 'resumable',
        method: upload.method,
        uploadUrl: upload.uploadUrl,
        headers: upload.headers,
        chunkSize: upload.chunkSize,
        expiresAt: upload.expiresAt,
      },
    });
  } catch (error) {
    logger.error('UPLOAD', 'Resumable upload initialization failed');
    return errorResponse(error);
  }
};
