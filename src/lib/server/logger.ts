type Area = 'AUTH' | 'STORAGE' | 'UPLOAD' | 'NOTE' | 'APP';

function write(level: 'info' | 'warn' | 'error', area: Area, message: string, error?: unknown): void {
  const suffix = error instanceof Error && process.env.NODE_ENV === 'development'
    ? `: ${error.name}: ${error.message}`
    : '';
  console[level](`[${area}] ${message}${suffix}`);
}

export const logger = {
  info: (area: Area, message: string) => write('info', area, message),
  warn: (area: Area, message: string) => write('warn', area, message),
  error: (area: Area, message: string, error?: unknown) => write('error', area, message, error),
};
