import type { APIRoute } from 'astro';
import { contentDisposition } from '../../../../lib/server/download';
import { errorResponse } from '../../../../lib/server/errors';
import { getStorageProvider } from '../../../../lib/server/storage';
import { assertStorageFileId } from '../../../../lib/server/validation';

export const GET: APIRoute = async ({ params }) => {
  try {
    assertStorageFileId(params.id);
    const file = await getStorageProvider().downloadFile(params.id);
    const headers = new Headers({
      'Cache-Control': 'private, no-store',
      'Content-Disposition': contentDisposition(file.metadata.name),
      'Content-Type': file.metadata.mimeType,
      'X-Content-Type-Options': 'nosniff',
    });
    if (file.metadata.size !== null) {
      headers.set('Content-Length', String(file.metadata.size));
    }
    return new Response(file.content, { status: 200, headers });
  } catch (error) {
    return errorResponse(error);
  }
};
