import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { EncryptedSecret } from './crypto';

export interface OAuthCredentialRow {
  id: string;
  provider: string;
  email: string;
  encrypted_refresh_token: string;
  iv: string;
  auth_tag: string;
  created_at: number;
  updated_at: number;
}

export interface CaptureInput {
  id: string;
  type: 'note' | 'image' | 'file';
  title: string;
  filename: string;
  mimeType: string;
  size: number;
  driveFileId: string;
  driveFolderId: string;
  webViewLink: string | null;
  status: 'uploaded';
}

export interface Capture {
  id: string;
  type: 'note' | 'image' | 'file';
  title: string;
  filename: string;
  mimeType: string;
  size: number;
  driveFileId: string;
  driveFolderId: string;
  webViewLink: string | null;
  status: string;
  createdAt: string;
}

let database: Database.Database | undefined;

export function databasePath(): string {
  return resolve(process.cwd(), 'data', 'work-capture.db');
}

export function getDatabase(): Database.Database {
  if (database) return database;
  const path = databasePath();
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  database = new Database(path);
  database.pragma('journal_mode = WAL');
  database.pragma('foreign_keys = ON');
  database.pragma('busy_timeout = 5000');
  database.exec(`
    CREATE TABLE IF NOT EXISTS oauth_credentials (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      email TEXT NOT NULL,
      encrypted_refresh_token TEXT NOT NULL,
      iv TEXT NOT NULL,
      auth_tag TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(provider, email)
    );

    CREATE TABLE IF NOT EXISTS captures (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK(type IN ('note', 'image', 'file')),
      title TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      drive_file_id TEXT NOT NULL,
      drive_folder_id TEXT NOT NULL,
      web_view_link TEXT,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS captures_created_at_idx ON captures(created_at DESC);
    CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at);
  `);
  return database;
}

export function checkDatabase(): boolean {
  return getDatabase().prepare('SELECT 1 AS ok').get() !== undefined;
}

export function getOAuthCredential(email: string): OAuthCredentialRow | undefined {
  return getDatabase().prepare(
    'SELECT * FROM oauth_credentials WHERE provider = ? AND email = ?',
  ).get('google', email.toLowerCase()) as OAuthCredentialRow | undefined;
}

export function saveOAuthCredential(email: string, encrypted: EncryptedSecret): void {
  const normalizedEmail = email.toLowerCase();
  const now = Date.now();
  getDatabase().prepare(`
    INSERT INTO oauth_credentials (
      id, provider, email, encrypted_refresh_token, iv, auth_tag, created_at, updated_at
    ) VALUES (?, 'google', ?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider, email) DO UPDATE SET
      encrypted_refresh_token = excluded.encrypted_refresh_token,
      iv = excluded.iv,
      auth_tag = excluded.auth_tag,
      updated_at = excluded.updated_at
  `).run(
    `google:${normalizedEmail}`,
    normalizedEmail,
    encrypted.ciphertext,
    encrypted.iv,
    encrypted.authTag,
    now,
    now,
  );
}

export function getSetting(key: string): string | undefined {
  const row = getDatabase().prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value;
}

export function setSetting(key: string, value: string): void {
  getDatabase().prepare(`
    INSERT INTO app_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value);
}

export function deleteSetting(key: string): void {
  getDatabase().prepare('DELETE FROM app_settings WHERE key = ?').run(key);
}

export function insertCapture(capture: CaptureInput): void {
  getDatabase().prepare(`
    INSERT INTO captures (
      id, type, title, filename, mime_type, size, drive_file_id,
      drive_folder_id, web_view_link, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    capture.id,
    capture.type,
    capture.title,
    capture.filename,
    capture.mimeType,
    capture.size,
    capture.driveFileId,
    capture.driveFolderId,
    capture.webViewLink,
    capture.status,
    Date.now(),
  );
}

interface CaptureRow {
  id: string;
  type: Capture['type'];
  title: string;
  filename: string;
  mime_type: string;
  size: number;
  drive_file_id: string;
  drive_folder_id: string;
  web_view_link: string | null;
  status: string;
  created_at: number;
}

export function listCaptures(limit = 50): Capture[] {
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 50);
  const rows = getDatabase().prepare(
    'SELECT * FROM captures ORDER BY created_at DESC LIMIT ?',
  ).all(safeLimit) as CaptureRow[];
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    filename: row.filename,
    mimeType: row.mime_type,
    size: row.size,
    driveFileId: row.drive_file_id,
    driveFolderId: row.drive_folder_id,
    webViewLink: row.web_view_link,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

export function upsertSession(idHash: string, email: string, expiresAt: number): void {
  const db = getDatabase();
  const transaction = db.transaction(() => {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
    db.prepare(
      'INSERT INTO sessions (id_hash, email, expires_at, created_at) VALUES (?, ?, ?, ?)',
    ).run(idHash, email.toLowerCase(), expiresAt, Date.now());
  });
  transaction();
}

export function findSession(idHash: string): { email: string; expires_at: number } | undefined {
  return getDatabase().prepare(
    'SELECT email, expires_at FROM sessions WHERE id_hash = ? AND expires_at > ?',
  ).get(idHash, Date.now()) as { email: string; expires_at: number } | undefined;
}

export function deleteSession(idHash: string): void {
  getDatabase().prepare('DELETE FROM sessions WHERE id_hash = ?').run(idHash);
}
