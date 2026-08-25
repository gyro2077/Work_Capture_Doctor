import type { APIRoute } from 'astro';
import { errorResponse } from '../../lib/server/errors';
import { getStorageProvider } from '../../lib/server/storage';

export const GET: APIRoute = async () => {
  try {
    return Response.json({ ok: true, files: await getStorageProvider().listFiles(30) });
  } catch (error) {
    return errorResponse(error);
  }
};
