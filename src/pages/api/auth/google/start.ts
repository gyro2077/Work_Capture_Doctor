import type { APIRoute } from 'astro';
import { createAuthorizationRequest } from '../../../../lib/server/auth';
import { errorResponse } from '../../../../lib/server/errors';
import { logger } from '../../../../lib/server/logger';
import { storeOAuthState } from '../../../../lib/server/session';

export const GET: APIRoute = ({ cookies, redirect }) => {
  try {
    const { url, state } = createAuthorizationRequest();
    storeOAuthState(cookies, state);
    logger.info('AUTH', 'OAuth started');
    return redirect(url);
  } catch (error) {
    logger.error('AUTH', 'OAuth could not be started', error);
    return errorResponse(error);
  }
};
