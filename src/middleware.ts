import { defineMiddleware } from 'astro:middleware';
import { errorResponse, AppError } from './lib/server/errors';
import { verifySession } from './lib/server/session';

const PUBLIC_PATHS = new Set([
  '/login',
  '/api/health',
  '/api/auth/login',
  '/api/auth/logout',
]);

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function applySecurityHeaders(response: Response): Response {
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set(
    'Content-Security-Policy',
    "default-src 'self'; base-uri 'self'; connect-src 'self' https://www.googleapis.com; form-action 'self'; frame-ancestors 'none'; img-src 'self' blob: data:; object-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'",
  );
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), display-capture=(), geolocation=()');
  return response;
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, url, cookies } = context;

  if (MUTATING_METHODS.has(request.method)) {
    const origin = request.headers.get('origin');
    if (!origin || origin !== url.origin) {
      return applySecurityHeaders(errorResponse(
        new AppError('CSRF_REJECTED', 'The request origin could not be verified.', 403),
      ));
    }
  }

  const session = verifySession(cookies);
  context.locals.session = session;

  if (url.pathname === '/login' && session) {
    return applySecurityHeaders(context.redirect('/'));
  }

  if (!PUBLIC_PATHS.has(url.pathname) && !session) {
    if (url.pathname.startsWith('/api/')) {
      return applySecurityHeaders(errorResponse(
        new AppError('UNAUTHORIZED', 'Authentication is required.', 401),
      ));
    }
    return applySecurityHeaders(context.redirect('/login'));
  }

  const response = await next();
  if (url.pathname.startsWith('/api/') || session) {
    response.headers.set('Cache-Control', 'no-store');
  }
  return applySecurityHeaders(response);
});
