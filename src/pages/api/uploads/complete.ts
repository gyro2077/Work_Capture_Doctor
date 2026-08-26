import type { APIRoute } from 'astro';
import { AppError, errorResponse } from '../../../lib/server/errors';
import { logger } from '../../../lib/server/logger';
import { getStorageProvider } from '../../../lib/server/storage';
import { completeUploadSchema } from '../../../lib/server/validation';

export const POST: APIRoute = async ({ request }) => {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_INPUT', 'A valid JSON request is required.', 400);
    }
    const parsed = completeUploadSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid upload completion request.', 400);
    }
    const file = await getStorageProvider().completeUpload({ uploadId: parsed.data.uploadId });
    return Response.json({ ok: true, file });
  } catch (error) {
    logger.error('UPLOAD', 'Resumable upload verification failed');
    return errorResponse(error);
  }
};
