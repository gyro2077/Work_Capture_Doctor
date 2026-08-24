import { neon } from '@neondatabase/serverless';
import { decryptSecret, encryptSecret, type EncryptedSecret } from './crypto';
import { getEnv } from './env';

const PROVIDER = 'google-drive';
let schemaPromise: Promise<void> | undefined;

function sqlClient() {
  return neon(getEnv().DATABASE_URL);
}

async function ensureSchema(): Promise<void> {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const sql = sqlClient();
      await sql`
        CREATE TABLE IF NOT EXISTS storage_credentials (
          provider TEXT PRIMARY KEY,
          encrypted_refresh_token TEXT NOT NULL,
          iv TEXT NOT NULL,
          auth_tag TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
    })().catch((error) => {
      schemaPromise = undefined;
      throw error;
    });
  }
  await schemaPromise;
}

interface CredentialRow {
  encrypted_refresh_token: string;
  iv: string;
  auth_tag: string;
}

async function readCredential(): Promise<CredentialRow | null> {
  await ensureSchema();
  const sql = sqlClient();
  const rows = await sql`
    SELECT encrypted_refresh_token, iv, auth_tag
    FROM storage_credentials
    WHERE provider = ${PROVIDER}
    LIMIT 1
  ` as CredentialRow[];
  return rows[0] ?? null;
}

export async function saveStorageRefreshToken(refreshToken: string): Promise<void> {
  const encrypted = encryptSecret(refreshToken);
  await ensureSchema();
  const sql = sqlClient();
  await sql`
    INSERT INTO storage_credentials (
      provider, encrypted_refresh_token, iv, auth_tag, created_at, updated_at
    ) VALUES (
      ${PROVIDER}, ${encrypted.ciphertext}, ${encrypted.iv}, ${encrypted.authTag}, NOW(), NOW()
    )
    ON CONFLICT (provider) DO UPDATE SET
      encrypted_refresh_token = EXCLUDED.encrypted_refresh_token,
      iv = EXCLUDED.iv,
      auth_tag = EXCLUDED.auth_tag,
      updated_at = NOW()
  `;
}

export async function getStorageRefreshToken(): Promise<string | null> {
  const row = await readCredential();
  if (!row) return null;
  const encrypted: EncryptedSecret = {
    ciphertext: row.encrypted_refresh_token,
    iv: row.iv,
    authTag: row.auth_tag,
  };
  return decryptSecret(encrypted);
}

export async function hasStorageCredential(): Promise<boolean> {
  return (await readCredential()) !== null;
}

export async function checkCredentialStore(): Promise<void> {
  await ensureSchema();
  const sql = sqlClient();
  await sql`SELECT 1`;
}
