import type { APIRoute } from 'astro';
import { errorResponse } from '../../../lib/server/errors';
import { getStorageProvider } from '../../../lib/server/storage';
import { assertStorageFileId } from '../../../lib/server/validation';

export const GET: APIRoute = async ({ params }) => {
  try {
    assertStorageFileId(params.id);
    return Response.json({
      ok: true,
      file: await getStorageProvider().getFileMetadata(params.id),
    });
  } catch (error) {
    return errorResponse(error);
  }
};

export const DELETE: APIRoute = async ({ params }) => {
  try {
    assertStorageFileId(params.id);
    await getStorageProvider().deleteFile(params.id);
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
};
