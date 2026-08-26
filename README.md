# Work Capture

Work Capture is a small full-stack Astro 7 portal for storing authorized notes, files, and explicitly pasted images in a configured storage provider. Astro serves both the interface and API routes. It does not capture screens automatically, tunnel traffic, or bypass network controls.

Backend-mediated storage access is permitted as a standard application architecture when the configured storage provider and transfer are authorized in the deployment environment. Do not implement this architecture for the purpose of circumventing organizational network or data-transfer controls.

## Requirements

- Node.js 24.x.
- npm.
- A PostgreSQL-compatible serverless database such as Neon.
- An authorized Google Cloud project when `STORAGE_PROVIDER=google-drive`.
- Vercel CLI for linking and deployment administration.

## Local development

Install dependencies and create the local environment file:

```bash
npm install
cp .env.example .env
npm run generate-access-key
```

Copy only the generated `APP_ACCESS_KEY_HASH=...` line into `.env`. Store the displayed access key in a password manager; it is shown once and cannot be recovered from the hash.

Generate the two independent cryptographic secrets locally:

```bash
openssl rand -base64 48
openssl rand -base64 32
```

Use the first output as `SESSION_SECRET` and the second as `TOKEN_ENCRYPTION_KEY`. Never commit `.env` or paste secret values into tickets, logs, or diagnostics.

Start the application:

```bash
npm run dev
```

Open `http://localhost:4000`. The development launcher rejects another port and refuses to start when port 4000 is occupied.

## Access key authentication

Work Capture does not use an email address or Google identity to grant access. `POST /api/auth/login` verifies the submitted key against `APP_ACCESS_KEY_HASH` with scrypt and a timing-safe comparison. Successful login creates a seven-day, HttpOnly, SameSite=Lax, HMAC-SHA256 signed cookie containing only an authenticated flag and issue/expiry timestamps. Production cookies are Secure.

The in-memory login rate limiter is intentionally basic and per server instance. It slows repeated local or single-instance attempts but is not a distributed Vercel-wide rate-limit service. Use Vercel Firewall or a shared rate-limit store if stronger abuse protection becomes necessary.

## Storage provider

The UI and capture APIs use the `StorageProvider` contract in `src/lib/server/storage/`. Google Drive is the currently implemented provider and uses only the `https://www.googleapis.com/auth/drive.file` scope.

Google authorization is separate from application login:

1. Sign in to Work Capture with the access key.
2. Select **Connect storage**, or open `/api/storage/connect`.
3. Approve the authorized Google Drive integration.
4. Return to the dashboard and confirm that Storage reports Connected.

The app creates `Work Capture/Notes`, `Work Capture/Images`, and `Work Capture/Files`. Recent captures are listed directly from those provider folders, so SQLite is not used.

Recent captures expose **Download** through the authenticated same-origin endpoint `/api/files/:id/download` and **Open** using the provider's `webViewLink`. Before returning bytes or metadata, the backend verifies that the requested file belongs to one of the folders managed by Work Capture. Provider credentials never reach the browser.

The storage contract exposes `initializeUpload()`, `completeUpload()`, optional `abortUpload()`, `uploadFile()`, `downloadFile()`, `createTextFile()`, `listFiles()`, `getFileMetadata()`, and `deleteFile()`. Astro API routes remain responsible for session authentication, input validation, authorization, safe response headers, and consistent errors.

### Upload architecture

Uploads use separate control and data planes. Every operation starts from the authenticated Work Capture UI, and permanent Google credentials remain server-side.

Small file:

```text
Browser -> authenticated /api/upload on Vercel -> StorageProvider
```

Large file:

```text
Browser -> authenticated /api/uploads/init on Vercel
        <- short-lived, upload-specific resumable session
Browser -> binary chunks directly to the authorized StorageProvider
Browser -> authenticated /api/uploads/complete on Vercel
Vercel -> verifies the preassigned file ID, folder, name, MIME, and size in StorageProvider
```

Large file bytes never cross a Vercel Function. The client uses `Blob.slice()` and Google Drive resumable uploads with chunk sizes that are multiples of 256 KiB. The browser holds the temporary upload session only for the current queue; it never receives the OAuth refresh token, general access token, client secret, database credential, or session secret.

The queue defaults to two concurrent files. Progress comes from bytes transferred by the browser, not a timer. Network errors, HTTP 429, and HTTP 5xx responses use bounded retries; before continuing, the client queries the provider-confirmed offset so it does not blindly restart at byte zero. Cancel uses an independent `AbortController` per file and does not interrupt other queue items. Refreshing the page discards browser `File` handles, so the user must select those files again.

The Google refresh token is the only app datum that requires durable server-side persistence. It is encrypted with AES-256-GCM and stored in the minimal `storage_credentials` table created automatically through `DATABASE_URL`. Access tokens are not persisted. When Google omits a refresh token during a later authorization, the existing encrypted refresh token is retained.

## Google Cloud configuration

1. Enable Google Drive API.
2. Configure the OAuth consent screen and any required test users.
3. Add `https://www.googleapis.com/auth/drive.file`.
4. Create OAuth credentials of type **Web application**.
5. Add the exact development Authorized redirect URI:

   `http://localhost:4000/api/auth/google/callback`

For production, add a second URI after the stable Vercel domain is known:

`https://PROJECT.vercel.app/api/auth/google/callback`

Set `APP_URL` to `https://PROJECT.vercel.app` and `GOOGLE_REDIRECT_URI` to that exact callback in the Vercel Production environment. Do not reuse the localhost callback in production.

## Environment variables

Required application variables:

- `SESSION_SECRET`
- `APP_ACCESS_KEY_HASH`
- `APP_URL`
- `STORAGE_PROVIDER`
- `DATABASE_URL`
- `TOKEN_ENCRYPTION_KEY`

Required for the Google Drive provider:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REDIRECT_URI`
- `GOOGLE_DRIVE_ROOT_FOLDER`

Upload configuration:

- `SMALL_UPLOAD_MAX_BYTES`
- `MAX_FILE_SIZE_BYTES`
- `UPLOAD_CHUNK_SIZE`
- `MAX_CONCURRENT_UPLOADS`
- `MAX_UPLOAD_RETRIES`

`SMALL_UPLOAD_MAX_BYTES` must remain below Vercel's Function request limit after multipart overhead. `UPLOAD_CHUNK_SIZE` must be a multiple of 256 KiB. `MAX_FILE_SIZE_BYTES` is an application ceiling, not a promise that every browser, network, account, or storage provider can complete that size.

Local-only configuration:

- `PORT` must be `4000`.

The previous email allow-list setting is removed and ignored. Delete it from local and Vercel environments. Vercel manages its own production runtime port; do not add `PORT=4000` as a production dependency.

## Tests and diagnostics

```bash
npm run test
npm run check
npm run smoke
npm run doctor
```

Tests cover access-key verification, signed sessions and upload tokens, multiple input/drop/paste selection, multipart construction, small/resumable strategy selection, queue concurrency and cancellation, retry policy, empty and oversized uploads, filename sanitization, note validation, environment validation, and AES-256-GCM encryption.

The local smoke test starts an isolated port-4000 server with disposable test-only configuration and verifies health, login rendering, protected redirects, failed and successful access-key login, empty-upload rejection, dashboard rendering, and logout. It does not contact Google or the credential database.

`npm run doctor` prints configuration names and safe statuses only. It never prints access keys, hashes, passwords, database URLs, OAuth client secrets, refresh/access tokens, cookies, or authorization headers. The same safe runtime information is available to an authenticated session at `GET /api/diagnostics`. `GET /api/health` is public and only returns `{ "status": "ok" }`.

## Build

```bash
npm run build
```

Astro uses `output: "server"` with `@astrojs/vercel`. The Vercel adapter owns the production runtime; `npm run start` is only a local port-4000 launcher, not a self-hosted production server.

## Vercel setup

Authenticate and link the existing project:

```bash
vercel whoami
vercel link
```

Add secrets interactively so their values are not embedded in shell history:

```bash
vercel env add SESSION_SECRET production
vercel env add APP_ACCESS_KEY_HASH production
vercel env add APP_URL production
vercel env add STORAGE_PROVIDER production
vercel env add DATABASE_URL production
vercel env add TOKEN_ENCRYPTION_KEY production
vercel env add GOOGLE_CLIENT_ID production
vercel env add GOOGLE_CLIENT_SECRET production
vercel env add GOOGLE_REDIRECT_URI production
vercel env add GOOGLE_DRIVE_ROOT_FOLDER production
vercel env add SMALL_UPLOAD_MAX_BYTES production
vercel env add MAX_FILE_SIZE_BYTES production
vercel env add UPLOAD_CHUNK_SIZE production
vercel env add MAX_CONCURRENT_UPLOADS production
vercel env add MAX_UPLOAD_RETRIES production
```

Repeat with `preview` only if preview deployments must be operational. Preview OAuth needs a deliberate callback strategy; do not assume a changing preview URL is registered or safe.

After linking to the correct existing Vercel project, connect its existing Git repository:

```bash
vercel git connect
```

Confirm in Vercel Project Settings → Git that the repository matches the current `origin` and that the Production Branch is `main`. Pushes to `main` then produce Production deployments; other branches produce Preview deployments according to the project settings.

## Production upload limits

Vercel Functions limit request and response payloads, so multipart files at or below `SMALL_UPLOAD_MAX_BYTES` may use `/api/upload`, while every larger file uses the resumable/direct route. Do not increase the small threshold to the platform limit: multipart boundaries and headers add overhead.

Google Drive resumable session URLs expire after one week. Work Capture preassigns a Drive file ID during initialization and signs that metadata into an opaque `uploadId`; `/api/uploads/complete` accepts the upload only after Drive returns matching metadata for that ID inside a managed folder. The resumable URL is an upload-specific bearer capability and must not be logged, copied into diagnostics, or persisted as a permanent credential.

This project does not use Vercel Blob, base64 transport, large in-memory buffers, Vercel filesystem persistence, or `/tmp` staging. Downloads continue through the existing authenticated streaming endpoint and remain subject to Vercel runtime and account limits.

## Troubleshooting

- **Port 4000 is already in use:** stop the other process. Work Capture does not silently select another port.
- **Invalid access key:** generate a new hash, store the plaintext key securely, and replace only `APP_ACCESS_KEY_HASH` in the target environment.
- **Storage not connected:** log in to Work Capture, then use **Connect storage** to complete provider authorization.
- **Large upload initialization fails:** confirm Drive authorization is connected and the configured maximum/chunk values pass `npm run doctor`.
- **Direct chunk request is blocked:** inspect the browser Network panel for the provider response and CORS details; never paste the resumable URL into a ticket or diagnostic.
- **Upload interrupted:** leave the page open so the queue can query Drive's confirmed offset and retry. After a reload, select the original file again.
- **redirect_uri_mismatch:** compare `GOOGLE_REDIRECT_URI` character-for-character with the Authorized redirect URI in Google Cloud.
- **Credential store unavailable:** verify `DATABASE_URL`, network access, and Neon project state without sharing the URL.
- **Stored credential unreadable:** restore the original `TOKEN_ENCRYPTION_KEY` or delete the unusable credential row and authorize storage again.
- **Vercel deployment does not start:** verify every required Environment Variable exists in the environment being deployed, then redeploy.

## Security notes

- Mutable requests require an exact same-origin `Origin` header, and Astro origin checking remains enabled.
- Security headers deny framing, sniffing, display capture, camera, and microphone permissions.
- Small uploads are capped below the Vercel payload limit. Large files are sliced into binary chunks and never buffered in full by the browser or a Vercel Function.
- Uploads are never written to `public/`, `/tmp`, or a persistent Vercel filesystem, and they are never encoded as base64.
- OAuth state is random, signed, short-lived, HttpOnly, and consumed once.
- Logs use event descriptions only and never log submitted keys, tokens, headers, cookies, or environment contents.
