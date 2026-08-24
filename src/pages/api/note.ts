import type { APIRoute } from 'astro';
import { AppError, errorResponse } from '../../lib/server/errors';
import { logger } from '../../lib/server/logger';
import { getStorageProvider } from '../../lib/server/storage';
import { formatNoteFilename, noteSchema } from '../../lib/server/validation';

export const POST: APIRoute = async ({ request }) => {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_INPUT', 'A valid JSON body is required.', 400);
    }
    const parsed = noteSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid note.', 400);
    }
    const filename = formatNoteFilename(parsed.data.title);
    const markdown = `# ${parsed.data.title}\n\n${parsed.data.content}\n`;
    const result = await getStorageProvider().createTextFile({ name: filename, content: markdown });
    logger.info('NOTE', 'Note created');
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
    logger.error('NOTE', 'Note creation failed');
    return errorResponse(error);
  }
};
