import type { APIRoute } from 'astro';
import { errorResponse, AppError } from '../../lib/server/errors';
import { logger } from '../../lib/server/logger';
import { getStorageProvider } from '../../lib/server/storage';
import { assertUploadFile, sanitizeFilename, uploadFieldsSchema } from '../../lib/server/validation';
import { getEnv } from '../../lib/server/env';

export const POST: APIRoute = async ({ request }) => {
  try {
    const form = await request.formData();
    const file = form.get('file');
    const env = getEnv();
    assertUploadFile(file, env.MAX_FILE_SIZE_BYTES);
    if (file.size > env.SMALL_UPLOAD_MAX_BYTES) {
      throw new AppError(
        'UPLOAD_REQUIRES_RESUMABLE',
        'This file must use the resumable upload flow.',
        413,
      );
    }
    const fields = uploadFieldsSchema.safeParse({
      title: typeof form.get('title') === 'string' && form.get('title') !== '' ? form.get('title') : undefined,
      category: typeof form.get('category') === 'string' && form.get('category') !== '' ? form.get('category') : undefined,
    });
    if (!fields.success) {
      throw new AppError('INVALID_INPUT', fields.error.issues[0]?.message ?? 'Invalid upload fields.', 400);
    }
    const filename = sanitizeFilename(file.name);
    const category = fields.data.category ?? (file.type.startsWith('image/') ? 'image' : 'file');
    const result = await getStorageProvider().uploadFile({
      name: filename,
      mimeType: file.type,
      content: Buffer.from(await file.arrayBuffer()),
      category,
    });
    logger.info('UPLOAD', `${file.type} uploaded`);
    return Response.json({
      ok: true,
      file: {
        id: result.id,
        name: result.name,
        driveFileId: result.id,
        webViewLink: result.webViewLink,
      },
    });
  } catch (error) {
    logger.error('UPLOAD', 'Upload failed');
    return errorResponse(error);
  }
};
