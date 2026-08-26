import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { hashAccessKey } from '../src/lib/server/access-key';

const origin = 'http://localhost:4000';
const accessKey = 'work-capture-smoke-test-key';
const accessKeyHash = await hashAccessKey(accessKey);
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const child = spawn(npmCommand, ['run', 'dev'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    NODE_ENV: 'test',
    PORT: '4000',
    APP_URL: origin,
    SESSION_SECRET: randomBytes(48).toString('base64url'),
    APP_ACCESS_KEY_HASH: accessKeyHash,
    STORAGE_PROVIDER: 'google-drive',
    DATABASE_URL: 'postgresql://smoke:smoke@127.0.0.1:1/work_capture',
    TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    GOOGLE_CLIENT_ID: 'smoke-client-id',
    GOOGLE_CLIENT_SECRET: 'smoke-client-secret',
    GOOGLE_REDIRECT_URI: `${origin}/api/auth/google/callback`,
    GOOGLE_DRIVE_ROOT_FOLDER: 'Work Capture',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverOutput = '';
child.stdout.on('data', (chunk) => { serverOutput += String(chunk).slice(-4000); });
child.stderr.on('data', (chunk) => { serverOutput += String(chunk).slice(-4000); });

async function waitForHealth(): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${origin}/api/health`);
      if (response.ok) return;
    } catch {
      // The server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Local server did not become healthy within 30 seconds.');
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

try {
  await waitForHealth();

  const health = await fetch(`${origin}/api/health`);
  assert(health.status === 200, 'GET /api/health did not return 200.');
  assert((await health.json() as { status?: string }).status === 'ok', 'Health payload was invalid.');

  const loginPage = await fetch(`${origin}/login`);
  assert(loginPage.status === 200, 'GET /login did not return 200.');
  assert((await loginPage.text()).includes('Access key'), 'Login page did not render the access-key form.');

  const protectedPage = await fetch(`${origin}/`, { redirect: 'manual' });
  assert(protectedPage.status === 302, 'Unauthenticated dashboard did not redirect.');
  assert(protectedPage.headers.get('location') === '/login', 'Dashboard redirect target was not /login.');

  const protectedDownload = await fetch(`${origin}/api/files/1ValidLookingDriveId/download`);
  assert(protectedDownload.status === 401, 'Unauthenticated download did not return 401.');

  const wrongLogin = await fetch(`${origin}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ accessKey: 'incorrect-smoke-key' }),
  });
  assert(wrongLogin.status === 401, 'Incorrect access key did not return 401.');

  const correctLogin = await fetch(`${origin}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ accessKey }),
  });
  assert(correctLogin.status === 200, 'Correct access key did not return 200.');
  const setCookie = correctLogin.headers.get('set-cookie');
  assert(setCookie, 'Correct login did not set a session cookie.');
  const cookie = setCookie.split(';', 1)[0];
  assert(!cookie.includes(accessKey), 'Session cookie contains the access key.');

  const dashboard = await fetch(`${origin}/`, { headers: { Cookie: cookie } });
  assert(dashboard.status === 200, 'Authenticated dashboard did not return 200.');
  assert((await dashboard.text()).includes('Quick note'), 'Dashboard did not render.');

  const emptyUpload = await fetch(`${origin}/api/upload`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: origin },
    body: new FormData(),
  });
  assert(emptyUpload.status === 400, 'Empty upload did not return 400.');
  const emptyPayload = await emptyUpload.json() as { error?: { code?: string } };
  assert(emptyPayload.error?.code === 'FILE_REQUIRED', 'Empty upload error code was not FILE_REQUIRED.');

  const aboveSmallThreshold = new FormData();
  aboveSmallThreshold.append(
    'file',
    new File([new Uint8Array(4 * 1024 * 1024 + 1)], 'large.bin', { type: 'application/octet-stream' }),
  );
  const routedLargeUpload = await fetch(`${origin}/api/upload`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: origin },
    body: aboveSmallThreshold,
  });
  assert(routedLargeUpload.status === 413, 'Large multipart upload did not return 413.');
  const routedLargePayload = await routedLargeUpload.json() as { error?: { code?: string } };
  assert(
    routedLargePayload.error?.code === 'UPLOAD_REQUIRES_RESUMABLE',
    'Large multipart upload was not routed to the resumable flow.',
  );

  const invalidInitialization = await fetch(`${origin}/api/uploads/init`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: 'empty.bin', mimeType: 'application/octet-stream', size: 0 }),
  });
  assert(invalidInitialization.status === 400, 'Empty resumable upload initialization did not return 400.');

  const invalidNote = await fetch(`${origin}/api/note`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '', content: '' }),
  });
  assert(invalidNote.status === 400, 'Invalid note did not return 400.');

  const diagnostics = await fetch(`${origin}/api/diagnostics`, { headers: { Cookie: cookie } });
  assert(diagnostics.status === 200, 'Authenticated diagnostics did not return 200.');
  const diagnosticText = await diagnostics.text();
  assert(!diagnosticText.includes(accessKey), 'Diagnostics contain the access key.');
  assert(!diagnosticText.includes(accessKeyHash), 'Diagnostics contain the access-key hash.');
  assert(!diagnosticText.includes(cookie), 'Diagnostics contain the session cookie.');

  const invalidDownload = await fetch(`${origin}/api/files/not-valid/download`, {
    headers: { Cookie: cookie },
  });
  assert(invalidDownload.status === 400, 'Invalid download file ID did not return 400.');

  const invalidDelete = await fetch(`${origin}/api/files/not-valid`, {
    method: 'DELETE',
    headers: { Cookie: cookie, Origin: origin },
  });
  assert(invalidDelete.status === 400, 'Invalid delete file ID did not return 400.');

  const logout = await fetch(`${origin}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: origin },
    redirect: 'manual',
  });
  assert(logout.status === 303, 'Logout did not return 303.');
  assert(logout.headers.get('location') === '/login', 'Logout did not redirect to /login.');

  process.stdout.write('[OK] GET /api/health -> 200\n');
  process.stdout.write('[OK] GET /login -> 200\n');
  process.stdout.write('[OK] Unauthenticated dashboard -> /login\n');
  process.stdout.write('[OK] Unauthenticated download -> 401\n');
  process.stdout.write('[OK] Incorrect access key -> 401\n');
  process.stdout.write('[OK] Correct access key -> authenticated dashboard\n');
  process.stdout.write('[OK] Empty upload -> FILE_REQUIRED\n');
  process.stdout.write('[OK] Large multipart upload -> resumable route required\n');
  process.stdout.write('[OK] Invalid resumable initialization -> 400\n');
  process.stdout.write('[OK] Invalid note -> 400\n');
  process.stdout.write('[OK] Authenticated diagnostics -> safe response\n');
  process.stdout.write('[OK] Invalid download/delete IDs -> 400\n');
  process.stdout.write('[OK] Logout -> /login\n');
} catch (error) {
  const message = error instanceof Error ? error.message : 'Unknown smoke-test failure.';
  process.stderr.write(`[FAIL] ${message}\n`);
  if (serverOutput) process.stderr.write('[INFO] Local server output was captured; inspect it locally if needed.\n');
  process.exitCode = 1;
} finally {
  child.kill('SIGTERM');
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(resolve, 3000);
    child.once('exit', () => {
      clearTimeout(timeout);
      resolve();
    });
  });
  spawnSync(process.execPath, ['node_modules/astro/bin/astro.mjs', 'dev', 'stop'], {
    cwd: process.cwd(),
    stdio: 'ignore',
  });
}
