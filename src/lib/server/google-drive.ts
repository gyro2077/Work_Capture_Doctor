import { Readable } from 'node:stream';
import { google, type drive_v3 } from 'googleapis';
import { decryptSecret } from './crypto';
import { deleteSetting, getOAuthCredential, getSetting, setSetting } from './db';
import { getEnv } from './env';
import { AppError } from './errors';
import { createOAuthClient } from './auth';
import { logger } from './logger';

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const ROOT_KEY = 'drive.folder.root';
const FOLDER_KEYS = {
  Notes: 'drive.folder.notes',
  Images: 'drive.folder.images',
  Files: 'drive.folder.files',
} as const;

export interface DriveUploadResult {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  webViewLink: string | null;
  folderId: string;
}

export function getOAuthClient() {
  const env = getEnv();
  const credential = getOAuthCredential(env.ALLOWED_GOOGLE_EMAIL);
  if (!credential) {
    throw new AppError('DRIVE_NOT_CONNECTED', 'Google Drive is not connected.', 503);
  }
  const oauthClient = createOAuthClient();
  oauthClient.setCredentials({
    refresh_token: decryptSecret({
      ciphertext: credential.encrypted_refresh_token,
      iv: credential.iv,
      authTag: credential.auth_tag,
    }),
  });
  return oauthClient;
}

export function getDriveClient(): drive_v3.Drive {
  return google.drive({ version: 'v3', auth: getOAuthClient() });
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function isFolderAvailable(drive: drive_v3.Drive, id: string): Promise<boolean> {
  try {
    const result = await drive.files.get({ fileId: id, fields: 'id,mimeType,trashed' });
    return result.data.mimeType === FOLDER_MIME && result.data.trashed !== true;
  } catch {
    return false;
  }
}

async function findOrCreateFolder(
  drive: drive_v3.Drive,
  name: string,
  parentId?: string,
): Promise<string> {
  const parentQuery = parentId ? ` and '${escapeDriveQuery(parentId)}' in parents` : '';
  const result = await drive.files.list({
    q: `name = '${escapeDriveQuery(name)}' and mimeType = '${FOLDER_MIME}' and trashed = false${parentQuery}`,
    spaces: 'drive',
    pageSize: 1,
    fields: 'files(id)',
  });
  const existing = result.data.files?.[0]?.id;
  if (existing) return existing;
  const created = await drive.files.create({
    requestBody: { name, mimeType: FOLDER_MIME, ...(parentId ? { parents: [parentId] } : {}) },
    fields: 'id',
  });
  if (!created.data.id) throw new AppError('DRIVE_ERROR', 'Google Drive did not return a folder ID.', 502);
  return created.data.id;
}

export async function ensureRootFolder(drive = getDriveClient()): Promise<string> {
  const cached = getSetting(ROOT_KEY);
  if (cached && await isFolderAvailable(drive, cached)) return cached;
  if (cached) deleteSetting(ROOT_KEY);
  const id = await findOrCreateFolder(drive, getEnv().GOOGLE_DRIVE_ROOT_FOLDER);
  setSetting(ROOT_KEY, id);
  logger.info('DRIVE', 'Root folder ready');
  return id;
}

export async function ensureFolder(
  name: keyof typeof FOLDER_KEYS,
  drive = getDriveClient(),
): Promise<string> {
  const key = FOLDER_KEYS[name];
  const cached = getSetting(key);
  if (cached && await isFolderAvailable(drive, cached)) return cached;
  if (cached) deleteSetting(key);
  const rootId = await ensureRootFolder(drive);
  const id = await findOrCreateFolder(drive, name, rootId);
  setSetting(key, id);
  return id;
}

async function createDriveFile(
  name: string,
  mimeType: string,
  content: Buffer,
  folder: keyof typeof FOLDER_KEYS,
): Promise<DriveUploadResult> {
  try {
    const drive = getDriveClient();
    const folderId = await ensureFolder(folder, drive);
    const result = await drive.files.create({
      requestBody: { name, parents: [folderId] },
      media: { mimeType, body: Readable.from(content) },
      fields: 'id,name,mimeType,size,webViewLink',
    });
    if (!result.data.id || !result.data.name) {
      throw new AppError('DRIVE_ERROR', 'Google Drive returned an incomplete upload result.', 502);
    }
    return {
      id: result.data.id,
      name: result.data.name,
      mimeType: result.data.mimeType ?? mimeType,
      size: Number(result.data.size ?? content.byteLength),
      webViewLink: result.data.webViewLink ?? null,
      folderId,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    logger.error('DRIVE', 'Drive request failed');
    throw new AppError('DRIVE_ERROR', 'Google Drive request failed.', 502, { cause: error });
  }
}

export function uploadFile(
  name: string,
  mimeType: string,
  content: Buffer,
  category: 'image' | 'file',
): Promise<DriveUploadResult> {
  return createDriveFile(name, mimeType, content, category === 'image' ? 'Images' : 'Files');
}

export function createTextFile(name: string, content: string): Promise<DriveUploadResult> {
  return createDriveFile(name, 'text/markdown', Buffer.from(content, 'utf8'), 'Notes');
}

export async function listRecentFiles(limit = 50): Promise<drive_v3.Schema$File[]> {
  const drive = getDriveClient();
  const result = await drive.files.list({
    q: 'trashed = false',
    orderBy: 'createdTime desc',
    pageSize: Math.min(Math.max(limit, 1), 50),
    fields: 'files(id,name,mimeType,size,createdTime,webViewLink)',
  });
  return result.data.files ?? [];
}

export async function checkDriveConnection(): Promise<{
  connected: true;
  email: string;
  rootFolderReady: true;
}> {
  try {
    const drive = getDriveClient();
    const [about, rootId] = await Promise.all([
      drive.about.get({ fields: 'user(emailAddress)' }),
      ensureRootFolder(drive),
    ]);
    return {
      connected: true,
      email: about.data.user?.emailAddress ?? getEnv().ALLOWED_GOOGLE_EMAIL,
      rootFolderReady: Boolean(rootId) as true,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('DRIVE_ERROR', 'Google Drive connection check failed.', 502, { cause: error });
  }
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return 'configured';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'*'.repeat(Math.max(3, local.length - visible.length))}@${domain}`;
}
