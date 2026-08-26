import type { APIRoute } from 'astro';
import { getEnv } from '../../lib/server/env';
import { sanitizedErrorDetails } from '../../lib/server/errors';
import { getStorageProvider } from '../../lib/server/storage';
import {
  checkCredentialStore,
  hasStorageCredential,
} from '../../lib/server/storage-credentials';

export const GET: APIRoute = async () => {
  const env = getEnv();
  const response: Record<string, unknown> = {
    app: {
      status: 'ok',
      version: '1.0.0',
      astro: '7',
      adapter: '@astrojs/vercel',
      buildEnvironment: env.VERCEL_ENV ?? env.NODE_ENV,
    },
    environment: {
      appUrl: env.APP_URL,
      localPort: env.PORT,
      accessKeyHashConfigured: true,
      sessionSecretConfigured: true,
      storageProvider: env.STORAGE_PROVIDER,
      databaseUrlConfigured: true,
      tokenEncryptionKeyConfigured: true,
      googleClientIdConfigured: true,
      googleClientSecretConfigured: true,
      redirectUri: env.GOOGLE_REDIRECT_URI,
    },
    uploads: {
      strategyConfigured: true,
      smallUploadThresholdConfigured: true,
      largeUploadProviderConfigured: env.STORAGE_PROVIDER === 'google-drive',
      maximumFileSizeConfigured: true,
      chunkSizeConfigured: true,
      maximumConcurrentUploads: env.MAX_CONCURRENT_UPLOADS,
      maximumRetries: env.MAX_UPLOAD_RETRIES,
    },
  };

  try {
    await checkCredentialStore();
    response.credentialStore = {
      connected: true,
      storageCredentialStored: await hasStorageCredential(),
    };
  } catch (error) {
    response.credentialStore = { connected: false, ...sanitizedErrorDetails(error) };
  }

  try {
    response.storage = await getStorageProvider().checkConnection();
  } catch (error) {
    response.storage = {
      connected: false,
      rootFolderReady: false,
      ...sanitizedErrorDetails(error),
    };
  }
  return Response.json(response);
};
