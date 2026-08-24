import { existsSync } from 'node:fs';
import { parseEnv, type AppEnv } from '../src/lib/server/env';

export function loadRuntimeEnv(): AppEnv {
  if (existsSync('.env')) process.loadEnvFile('.env');
  return parseEnv(process.env);
}
