import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { loadRuntimeEnv } from './runtime-env';

const env = loadRuntimeEnv();
if (env.PORT !== 4000) {
  throw new Error('Development requires PORT=4000 because the OAuth redirect URI is fixed to localhost:4000.');
}
if (env.GOOGLE_REDIRECT_URI !== 'http://localhost:4000/api/auth/google/callback') {
  throw new Error('Development GOOGLE_REDIRECT_URI must be exactly http://localhost:4000/api/auth/google/callback.');
}
if (env.APP_URL !== 'http://localhost:4000') {
  throw new Error('Development APP_URL must be exactly http://localhost:4000.');
}

await new Promise<void>((resolve, reject) => {
  const probe = createServer();
  probe.once('error', () => reject(new Error('Port 4000 is already in use. Work Capture did not start because OAuth requires this exact port.')));
  probe.listen(4000, 'localhost', () => probe.close(() => resolve()));
});

const child = spawn(process.execPath, ['node_modules/astro/bin/astro.mjs', 'dev'], {
  stdio: 'inherit',
  env: process.env,
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => child.kill(signal));
}
child.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
