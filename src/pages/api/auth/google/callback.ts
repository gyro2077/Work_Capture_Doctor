import type { APIRoute } from 'astro';
import { completeGoogleAuthorization } from '../../../../lib/server/auth';
import { AppError } from '../../../../lib/server/errors';
import { logger } from '../../../../lib/server/logger';
import { consumeOAuthState, createSession } from '../../../../lib/server/session';

export const GET: APIRoute = async ({ url, cookies, redirect }) => {
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code');
  const providerError = url.searchParams.get('error');

  try {
    if (!consumeOAuthState(cookies, state)) {
      throw new AppError('AUTH_STATE_INVALID', 'OAuth state is invalid or expired.', 400);
    }
    if (providerError || !code) {
      throw new AppError('AUTH_FAILED', 'Google authorization was cancelled or rejected.', 401);
    }
    const email = await completeGoogleAuthorization(code);
    createSession(cookies, email);
    logger.info('AUTH', 'OAuth callback successful');
    return redirect('/');
  } catch (error) {
    const codeValue = error instanceof AppError ? error.code : 'AUTH_FAILED';
    logger.error('AUTH', 'OAuth callback failed');
    return redirect(`/login?error=${encodeURIComponent(codeValue)}`);
  }
};
