import type { APIRoute } from 'astro';
import { errorResponse } from '../../../lib/server/errors';
import { checkDriveConnection, maskEmail } from '../../../lib/server/google-drive';

export const GET: APIRoute = async () => {
  try {
    const status = await checkDriveConnection();
    return Response.json({
      connected: status.connected,
      email: maskEmail(status.email),
      rootFolderReady: status.rootFolderReady,
    });
  } catch (error) {
    return errorResponse(error);
  }
};
