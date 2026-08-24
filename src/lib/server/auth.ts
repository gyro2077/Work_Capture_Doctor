import { randomBytes } from 'node:crypto';
import { google } from 'googleapis';
import { encryptSecret } from './crypto';
import { getOAuthCredential, saveOAuthCredential } from './db';
import { getEnv } from './env';
import { AppError } from './errors';
import { isAllowedEmail } from './validation';

const SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.file',
];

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
  const oauthClient = createOAuthClient();
  return {
    state,
    url: oauthClient.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: true,
      scope: SCOPES,
      state,
      login_hint: getEnv().ALLOWED_GOOGLE_EMAIL,
    }),
  };
}

export async function completeGoogleAuthorization(code: string): Promise<string> {
  const env = getEnv();
  const oauthClient = createOAuthClient();
  const { tokens } = await oauthClient.getToken(code);
  if (!tokens.id_token) {
    throw new AppError('AUTH_FAILED', 'Google did not return a verifiable identity.', 401);
  }
  const ticket = await oauthClient.verifyIdToken({
    idToken: tokens.id_token,
    audience: env.GOOGLE_CLIENT_ID,
  });
  const payload = ticket.getPayload();
  const email = payload?.email;
  if (!email || payload.email_verified !== true) {
    throw new AppError('AUTH_FAILED', 'Google account email could not be verified.', 401);
  }
  if (!isAllowedEmail(email, env.ALLOWED_GOOGLE_EMAIL)) {
    throw new AppError('AUTH_FORBIDDEN', 'This Google account is not authorized.', 403);
  }

  if (tokens.refresh_token) {
    saveOAuthCredential(email, encryptSecret(tokens.refresh_token));
  } else if (!getOAuthCredential(email)) {
    throw new AppError(
      'DRIVE_NOT_CONNECTED',
      'Google did not return offline access. Revoke the app grant and authorize it again.',
      503,
    );
  }
  return email.toLowerCase();
}
