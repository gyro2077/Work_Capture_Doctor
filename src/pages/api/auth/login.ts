import type { APIRoute } from 'astro';
import { z } from 'zod';
import { verifyAccessKey } from '../../../lib/server/access-key';
import { AppError, errorResponse } from '../../../lib/server/errors';
import {
  clearLoginFailures,
  loginRateLimitStatus,
  recordLoginFailure,
} from '../../../lib/server/login-rate-limit';
import { logger } from '../../../lib/server/logger';
import { createSession } from '../../../lib/server/session';

const loginSchema = z.object({
  accessKey: z.string().min(1).max(1024),
}).strict();

export const POST: APIRoute = async ({ request, cookies }) => {
  try {
    const rateLimit = loginRateLimitStatus(request);
    if (!rateLimit.allowed) {
      return new Response(JSON.stringify({
        ok: false,
        error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' },
      }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': String(rateLimit.retryAfter) },
      });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_INPUT', 'A valid JSON body is required.', 400);
    }
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success || !await verifyAccessKey(parsed.data.accessKey)) {
      recordLoginFailure(request);
      throw new AppError('INVALID_ACCESS_KEY', 'Invalid access key.', 401);
    }

    clearLoginFailures(request);
    createSession(cookies);
    logger.info('AUTH', 'Application session created');
    return Response.json({ ok: true });
  } catch (error) {
    logger.warn('AUTH', 'Application login rejected');
    return errorResponse(error);
  }
};
