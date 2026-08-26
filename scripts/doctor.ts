import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { envSchema } from '../src/lib/server/env';
import { hasStorageCredential } from '../src/lib/server/storage-credentials';

if (existsSync('.env')) process.loadEnvFile('.env');

let failed = false;
const ok = (message: string) => process.stdout.write(`[OK] ${message}\n`);
const warn = (message: string) => process.stdout.write(`[WARN] ${message}\n`);
const fail = (message: string) => {
  failed = true;
  process.stdout.write(`[FAIL] ${message}\n`);
};

const [major, minor] = process.versions.node.split('.').map(Number);
if (major === 24) ok(`Node ${major}.${minor}`);
else fail('Node 24.x is required');

const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as {
  dependencies?: Record<string, string>;
};
if (packageJson.dependencies?.astro?.includes('7.')) ok('Astro 7 configured');
else fail('Astro 7 is not configured');
if (packageJson.dependencies?.['@astrojs/vercel']) ok('@astrojs/vercel configured');
else fail('@astrojs/vercel is not configured');

const secretNames = [
  'SESSION_SECRET',
  'APP_ACCESS_KEY_HASH',
  'DATABASE_URL',
  'TOKEN_ENCRYPTION_KEY',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
] as const;
for (const name of secretNames) {
  if (process.env[name]?.trim()) ok(`${name} configured`);
  else fail(`${name} is not configured`);
}

for (const name of ['APP_URL', 'STORAGE_PROVIDER', 'GOOGLE_REDIRECT_URI'] as const) {
  if (process.env[name]?.trim()) ok(`${name} configured`);
  else fail(`${name} is not configured`);
}

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const alreadyReported = new Set<string>();
  for (const issue of parsed.error.issues) {
    const name = issue.path.join('.') || 'environment';
    if (alreadyReported.has(name) || !process.env[name]?.trim()) continue;
    alreadyReported.add(name);
    fail(`${name} is configured but invalid`);
  }
} else {
  ok(`Redirect URI: ${parsed.data.GOOGLE_REDIRECT_URI}`);
  ok(`Storage provider: ${parsed.data.STORAGE_PROVIDER}`);
  ok('Upload strategy configured (small + resumable direct)');
  ok('Small upload threshold configured');
  ok('Large upload provider configured');
  ok('Maximum file size configured');
  ok('Resumable chunk size configured');
}

const config = readFileSync('astro.config.mjs', 'utf8');
if (/adapter:\s*vercel\(/.test(config)) ok('Vercel adapter is active');
else fail('Vercel adapter was not found in astro.config.mjs');
if (/port:\s*4000/.test(config) && /strictPort:\s*true/.test(config)) ok('Astro local port 4000 is strict');
else fail('Astro port 4000 strict configuration was not found');

const isVercel = Boolean(process.env.VERCEL);
if (isVercel) ok(`Build environment: Vercel ${process.env.VERCEL_ENV ?? 'unknown'}`);
else ok('Build environment: local');

if (parsed.success) {
  try {
    if (await hasStorageCredential()) ok('Storage authorization is initialized');
    else warn('Storage authorization is not initialized');
  } catch {
    warn('Credential store could not be reached');
  }
} else {
  warn('Storage authorization was not checked because configuration is incomplete');
}

if (!isVercel) {
  await new Promise<void>((resolve) => {
    const probe = createServer();
    probe.once('error', () => {
      warn('Port 4000 is currently in use');
      resolve();
    });
    probe.listen(4000, '127.0.0.1', () => probe.close(() => {
      ok('Port 4000 is available');
      resolve();
    }));
  });
} else {
  ok('Vercel manages the production runtime port');
}

process.stdout.write(failed ? '[RESULT] Configuration needs attention\n' : '[RESULT] Ready\n');
process.exitCode = failed ? 1 : 0;
