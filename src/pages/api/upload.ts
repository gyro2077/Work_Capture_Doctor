import type { APIRoute } from 'astro';
import { randomUUID } from 'node:crypto';
import { insertCapture } from '../../lib/server/db';
import { errorResponse, AppError } from '../../lib/server/errors';
import { uploadFile } from '../../lib/server/google-drive';
import { logger } from '../../lib/server/logger';
import { assertFileSize, sanitizeFilename, uploadFieldsSchema } from '../../lib/server/validation';

export const POST: APIRoute = async ({ request }) => {
  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      throw new AppError('FILE_REQUIRED', 'A file is required.', 400);
    }
    if (!file.type.trim()) {
      throw new AppError('FILE_TYPE_REQUIRED', 'The file MIME type is required.', 400);
    }
    assertFileSize(file.size);
    const fields = uploadFieldsSchema.safeParse({
      title: typeof form.get('title') === 'string' && form.get('title') !== '' ? form.get('title') : undefined,
      category: typeof form.get('category') === 'string' && form.get('category') !== '' ? form.get('category') : undefined,
    });
    if (!fields.success) {
      throw new AppError('INVALID_INPUT', fields.error.issues[0]?.message ?? 'Invalid upload fields.', 400);
    }
    const filename = sanitizeFilename(file.name);
    const category = fields.data.category ?? (file.type.startsWith('image/') ? 'image' : 'file');
    const result = await uploadFile(filename, file.type, Buffer.from(await file.arrayBuffer()), category);
    const id = randomUUID();
    insertCapture({
      id,
      type: category,
      title: fields.data.title || filename,
      filename,
      mimeType: file.type,
      size: file.size,
      driveFileId: result.id,
      driveFolderId: result.folderId,
      webViewLink: result.webViewLink,
      status: 'uploaded',
    });
    logger.info('UPLOAD', `${file.type} uploaded`);
    return Response.json({
      ok: true,
      file: { id, name: result.name, driveFileId: result.id, webViewLink: result.webViewLink },
    });
  } catch (error) {
    logger.error('UPLOAD', 'Upload failed');
    return errorResponse(error);
  }
};
