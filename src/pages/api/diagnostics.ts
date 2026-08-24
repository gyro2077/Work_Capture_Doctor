import type { APIRoute } from 'astro';
import { checkDatabase, getOAuthCredential } from '../../lib/server/db';
import { getEnv } from '../../lib/server/env';
import { sanitizedErrorDetails } from '../../lib/server/errors';
import { checkDriveConnection } from '../../lib/server/google-drive';

export const GET: APIRoute = async () => {
  const env = getEnv();
  const response: Record<string, unknown> = {
    app: { status: 'ok', version: '1.0.0' },
    environment: {
      googleClientIdConfigured: true,
      googleClientSecretConfigured: true,
      redirectUri: env.GOOGLE_REDIRECT_URI,
      allowedEmailConfigured: true,
      sessionSecretConfigured: true,
      encryptionKeyConfigured: true,
    },
    database: { connected: checkDatabase() },
    oauth: { credentialStored: Boolean(getOAuthCredential(env.ALLOWED_GOOGLE_EMAIL)) },
  };
  try {
    const drive = await checkDriveConnection();
    response.drive = { connected: drive.connected, rootFolderReady: drive.rootFolderReady };
  } catch (error) {
    response.drive = { connected: false, rootFolderReady: false, ...sanitizedErrorDetails(error) };
  }
  return Response.json(response);
};
