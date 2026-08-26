export type ErrorCode =
  | 'UNAUTHORIZED'
  | 'INVALID_ACCESS_KEY'
  | 'RATE_LIMITED'
  | 'AUTH_STATE_INVALID'
  | 'AUTH_FAILED'
  | 'STORAGE_NOT_CONNECTED'
  | 'STORAGE_ERROR'
  | 'UPLOAD_FAILED'
  | 'UPLOAD_INITIALIZATION_FAILED'
  | 'UPLOAD_INCOMPLETE'
  | 'UPLOAD_SESSION_INVALID'
  | 'UPLOAD_REQUIRES_RESUMABLE'
  | 'FILE_REQUIRED'
  | 'FILE_EMPTY'
  | 'FILE_TOO_LARGE'
  | 'FILE_TYPE_REQUIRED'
  | 'FILE_NOT_FOUND'
  | 'DOWNLOAD_FAILED'
  | 'DELETE_FAILED'
  | 'INVALID_INPUT'
  | 'CSRF_REJECTED'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly status = 400,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'AppError';
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  return new AppError('INTERNAL_ERROR', 'An unexpected error occurred.', 500, { cause: error });
}

export function errorResponse(error: unknown): Response {
  const appError = toAppError(error);
  return Response.json(
    { ok: false, error: { code: appError.code, message: appError.message } },
    { status: appError.status },
  );
}

export function sanitizedErrorDetails(error: unknown): { errorCode: string; errorMessage: string } {
  const appError = toAppError(error);
  return { errorCode: appError.code, errorMessage: appError.message };
}
