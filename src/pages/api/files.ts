import type { APIRoute } from 'astro';
import { listCaptures } from '../../lib/server/db';
import { errorResponse } from '../../lib/server/errors';

export const GET: APIRoute = () => {
  try {
    return Response.json({ ok: true, files: listCaptures(50) });
  } catch (error) {
    return errorResponse(error);
  }
};
