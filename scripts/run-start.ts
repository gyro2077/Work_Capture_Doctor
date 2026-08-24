import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { loadRuntimeEnv } from './runtime-env';

const env = loadRuntimeEnv();
if (!existsSync('dist/server/entry.mjs')) {
  throw new Error('Production build not found. Run npm run build first.');
}
const child = spawn(process.execPath, ['dist/server/entry.mjs'], {
  stdio: 'inherit',
  env: { ...process.env, HOST: env.HOST, PORT: String(env.PORT), NODE_ENV: 'production' },
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => child.kill(signal));
}
child.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
