import { randomBytes } from 'node:crypto';
import { google } from 'googleapis';
import { getEnv } from './env';
import { AppError } from './errors';
import { getStorageRefreshToken, saveStorageRefreshToken } from './storage-credentials';

const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

export function createOAuthClient() {
  const env = getEnv();
  return new google.auth.OAuth2(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_REDIRECT_URI,
  );
}

export function createAuthorizationRequest(): { url: string; state: string } {
  const state = randomBytes(32).toString('base64url');
  return {
    state,
    url: createOAuthClient().generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: true,
      scope: SCOPES,
      state,
    }),
  };
}

export async function completeGoogleAuthorization(code: string): Promise<void> {
  const oauthClient = createOAuthClient();
  const { tokens } = await oauthClient.getToken(code);
  if (tokens.refresh_token) {
    await saveStorageRefreshToken(tokens.refresh_token);
    return;
  }
  if (!await getStorageRefreshToken()) {
    throw new AppError(
      'STORAGE_NOT_CONNECTED',
      'Google did not return offline access. Revoke the app grant and authorize it again.',
      503,
    );
  }
}
