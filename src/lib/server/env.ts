import { z } from 'zod';

const encryptionKeySchema = z.string().min(1).refine((value) => {
  if (/^[a-fA-F0-9]{64}$/.test(value)) return true;
  try {
    return Buffer.from(value, 'base64').length === 32;
  } catch {
    return false;
  }
}, 'must be 32 bytes encoded as base64, or 64 hexadecimal characters');

export const envSchema = z.object({
  GOOGLE_CLIENT_ID: z.string().trim().min(1),
  GOOGLE_CLIENT_SECRET: z.string().trim().min(1),
  GOOGLE_REDIRECT_URI: z.url().refine(
    (value) => new URL(value).pathname === '/api/auth/google/callback',
    'must end with /api/auth/google/callback',
  ),
  ALLOWED_GOOGLE_EMAIL: z.email().transform((value) => value.toLowerCase()),
  SESSION_SECRET: z.string().min(32),
  TOKEN_ENCRYPTION_KEY: encryptionKeySchema,
  GOOGLE_DRIVE_ROOT_FOLDER: z.string().trim().min(1).default('Work Capture'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().trim().min(1).default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | undefined;

export function formatEnvError(error: z.ZodError): string {
  const issue = error.issues[0];
  const variable = issue?.path.join('.') || 'unknown';
  if (issue?.code === 'invalid_type' || issue?.message.includes('Too small')) {
    return `Missing or invalid required environment variable: ${variable}`;
  }
  return `Invalid environment variable ${variable}: ${issue?.message ?? 'invalid value'}`;
}

export function parseEnv(source: NodeJS.ProcessEnv | Record<string, string | undefined>): AppEnv {
  const required = [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'GOOGLE_REDIRECT_URI',
    'ALLOWED_GOOGLE_EMAIL',
    'SESSION_SECRET',
    'TOKEN_ENCRYPTION_KEY',
  ] as const;
  for (const name of required) {
    if (!source[name]?.trim()) throw new Error(`Missing required environment variable: ${name}`);
  }
  const result = envSchema.safeParse(source);
  if (!result.success) throw new Error(formatEnvError(result.error));
  return result.data;
}

export function getEnv(): AppEnv {
  cachedEnv ??= parseEnv(process.env);
  return cachedEnv;
}

export function resetEnvCacheForTests(): void {
  cachedEnv = undefined;
}
