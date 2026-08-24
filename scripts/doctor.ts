import { accessSync, constants, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { checkDatabase, getOAuthCredential } from '../src/lib/server/db';
import { envSchema } from '../src/lib/server/env';

if (existsSync('.env')) process.loadEnvFile('.env');

let failed = false;
const ok = (message: string) => process.stdout.write(`[OK] ${message}\n`);
const warn = (message: string) => process.stdout.write(`[WARN] ${message}\n`);
const fail = (message: string) => { failed = true; process.stdout.write(`[FAIL] ${message}\n`); };

const [major, minor] = process.versions.node.split('.').map(Number);
if (major > 22 || (major === 22 && minor >= 12)) ok(`Node ${major}.${minor}`);
else fail('Node 22.12 or newer is required');

const secretNames = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'ALLOWED_GOOGLE_EMAIL', 'SESSION_SECRET', 'TOKEN_ENCRYPTION_KEY'] as const;
for (const name of secretNames) {
  if (process.env[name]?.trim()) ok(`${name} configured`);
  else fail(`${name} is not configured`);
}

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  for (const issue of parsed.error.issues) {
    const name = issue.path.join('.') || 'environment';
    if (secretNames.includes(name as typeof secretNames[number]) && process.env[name]?.trim()) {
      fail(`${name} is configured but invalid`);
    }
  }
}

const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim();
const production = process.env.NODE_ENV === 'production';
if (!redirectUri) {
  fail('GOOGLE_REDIRECT_URI is not configured');
} else {
  ok(`Redirect URI: ${redirectUri}`);
  try {
    const redirectUrl = new URL(redirectUri);
    if (!production && redirectUri === 'http://localhost:4000/api/auth/google/callback') {
      ok('Local OAuth redirect URI matches exactly');
    } else if (production && redirectUrl.protocol === 'https:' && redirectUrl.pathname === '/api/auth/google/callback') {
      ok('Production OAuth redirect URI is valid');
    } else {
      fail(production ? 'Production OAuth redirect URI must use HTTPS and the callback path' : 'Local OAuth redirect URI does not match the required callback');
    }
  } catch {
    fail('GOOGLE_REDIRECT_URI is not a valid URL');
  }
}

const configuredPort = Number(process.env.PORT ?? 4000);
if (!production && configuredPort === 4000) ok('PORT is configured as 4000');
else if (production && Number.isInteger(configuredPort) && configuredPort > 0 && configuredPort <= 65535) ok('Production PORT is valid');
else fail(production ? 'Production PORT is invalid' : 'PORT must be 4000 for local OAuth');

try {
  mkdirSync('data', { recursive: true, mode: 0o700 });
  accessSync('data', constants.R_OK | constants.W_OK);
  ok('data directory is readable and writable');
  if (checkDatabase()) ok('SQLite');
  else fail('SQLite query failed');
} catch {
  fail('data directory or SQLite is unavailable');
}

const config = readFileSync('astro.config.mjs', 'utf8');
if (/port:\s*4000/.test(config) && /strictPort:\s*true/.test(config)) ok('Astro port 4000 is strict');
else fail('Astro port 4000 strict configuration was not found');

if (parsed.success && getOAuthCredential(parsed.data.ALLOWED_GOOGLE_EMAIL)) ok('OAuth credential is initialized');
else warn('OAuth token not initialized');

await new Promise<void>((resolve) => {
  const probe = createServer();
  probe.once('error', () => { warn('Port 4000 is currently in use'); resolve(); });
  probe.listen(4000, '127.0.0.1', () => probe.close(() => { ok('Port 4000 is available'); resolve(); }));
});

process.stdout.write(failed ? '[RESULT] Configuration needs attention\n' : '[RESULT] Ready\n');
process.exitCode = failed ? 1 : 0;
