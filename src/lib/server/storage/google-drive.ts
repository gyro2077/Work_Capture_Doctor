import { Readable } from 'node:stream';
import { google, type drive_v3 } from 'googleapis';
import { createOAuthClient } from '../auth';
import { getEnv } from '../env';
import { AppError } from '../errors';
import { logger } from '../logger';
import { getStorageRefreshToken } from '../storage-credentials';
import type {
  CaptureType,
  CreateTextFileInput,
  StorageProvider,
  StorageStatus,
  StoredFile,
  UploadFileInput,
} from './StorageProvider';

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const FOLDERS = ['Notes', 'Images', 'Files'] as const;
type FolderName = typeof FOLDERS[number];

interface FolderIds {
  root: string;
  Notes: string;
  Images: string;
  Files: string;
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function mapType(folder: FolderName): CaptureType {
  if (folder === 'Notes') return 'note';
  if (folder === 'Images') return 'image';
  return 'file';
}

function isAuthorizationFailure(error: unknown): boolean {
  const value = error as {
    code?: unknown;
    response?: { status?: unknown; data?: { error?: unknown } };
  };
  return value?.code === 401
    || value?.response?.status === 401
    || value?.response?.data?.error === 'invalid_grant';
}

export class GoogleDriveProvider implements StorageProvider {
  private folderPromise: Promise<FolderIds> | undefined;

  private async getDriveClient(): Promise<drive_v3.Drive> {
    const refreshToken = await getStorageRefreshToken();
    if (!refreshToken) {
      throw new AppError('STORAGE_NOT_CONNECTED', 'Storage is not connected.', 503);
    }
    const oauthClient = createOAuthClient();
    oauthClient.setCredentials({ refresh_token: refreshToken });
    return google.drive({ version: 'v3', auth: oauthClient });
  }

  private async findOrCreateFolder(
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
      requestBody: {
        name,
        mimeType: FOLDER_MIME,
        ...(parentId ? { parents: [parentId] } : {}),
      },
      fields: 'id',
    });
    if (!created.data.id) {
      throw new AppError('STORAGE_ERROR', 'Storage did not return a folder ID.', 502);
    }
    return created.data.id;
  }

  private async resolveFolders(): Promise<FolderIds> {
    const drive = await this.getDriveClient();
    const root = await this.findOrCreateFolder(drive, getEnv().GOOGLE_DRIVE_ROOT_FOLDER);
    const entries = await Promise.all(FOLDERS.map(async (name) => [
      name,
      await this.findOrCreateFolder(drive, name, root),
    ] as const));
    const children = Object.fromEntries(entries) as Pick<FolderIds, FolderName>;
    logger.info('STORAGE', 'Storage folders ready');
    return { root, ...children };
  }

  private async getFolders(): Promise<FolderIds> {
    this.folderPromise ??= this.resolveFolders().catch((error) => {
      this.folderPromise = undefined;
      throw error;
    });
    return this.folderPromise;
  }

  async ensureFolders(): Promise<void> {
    await this.getFolders();
  }

  private async createFile(
    name: string,
    mimeType: string,
    content: Buffer,
    folder: FolderName,
  ): Promise<StoredFile> {
    try {
      const [drive, folders] = await Promise.all([this.getDriveClient(), this.getFolders()]);
      const result = await drive.files.create({
        requestBody: {
          name,
          parents: [folders[folder]],
          appProperties: { workCaptureType: mapType(folder) },
        },
        media: { mimeType, body: Readable.from(content) },
        fields: 'id,name,mimeType,size,createdTime,webViewLink,webContentLink',
      });
      if (!result.data.id || !result.data.name) {
        throw new AppError('STORAGE_ERROR', 'Storage returned an incomplete upload result.', 502);
      }
      return {
        id: result.data.id,
        name: result.data.name,
        type: mapType(folder),
        mimeType: result.data.mimeType ?? mimeType,
        size: result.data.size ? Number(result.data.size) : content.byteLength,
        createdAt: result.data.createdTime ?? new Date().toISOString(),
        webViewLink: result.data.webViewLink ?? null,
        downloadUrl: result.data.webContentLink ?? null,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (isAuthorizationFailure(error)) {
        throw new AppError('STORAGE_NOT_CONNECTED', 'Storage authorization is invalid or expired.', 503);
      }
      logger.error('STORAGE', 'Storage request failed');
      throw new AppError('UPLOAD_FAILED', 'The file could not be uploaded.', 502, { cause: error });
    }
  }

  uploadFile(input: UploadFileInput): Promise<StoredFile> {
    return this.createFile(
      input.name,
      input.mimeType,
      input.content,
      input.category === 'image' ? 'Images' : 'Files',
    );
  }

  createTextFile(input: CreateTextFileInput): Promise<StoredFile> {
    return this.createFile(
      input.name,
      'text/markdown',
      Buffer.from(input.content, 'utf8'),
      'Notes',
    );
  }

  async listRecentFiles(limit: number): Promise<StoredFile[]> {
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 30);
    try {
      const [drive, folders] = await Promise.all([this.getDriveClient(), this.getFolders()]);
      const groups = await Promise.all(FOLDERS.map(async (folder) => {
        const result = await drive.files.list({
          q: `'${escapeDriveQuery(folders[folder])}' in parents and trashed = false`,
          orderBy: 'createdTime desc',
          pageSize: safeLimit,
          fields: 'files(id,name,mimeType,size,createdTime,webViewLink,webContentLink)',
        });
        return (result.data.files ?? []).flatMap((file): StoredFile[] => {
          if (!file.id || !file.name) return [];
          return [{
            id: file.id,
            name: file.name,
            type: mapType(folder),
            mimeType: file.mimeType ?? 'application/octet-stream',
            size: file.size ? Number(file.size) : null,
            createdAt: file.createdTime ?? new Date(0).toISOString(),
            webViewLink: file.webViewLink ?? null,
            downloadUrl: file.webContentLink ?? null,
          }];
        });
      }));
      return groups.flat()
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, safeLimit);
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (isAuthorizationFailure(error)) {
        throw new AppError('STORAGE_NOT_CONNECTED', 'Storage authorization is invalid or expired.', 503);
      }
      throw new AppError('STORAGE_ERROR', 'Recent files could not be loaded.', 502, { cause: error });
    }
  }

  async checkConnection(): Promise<StorageStatus> {
    try {
      const refreshToken = await getStorageRefreshToken();
      if (!refreshToken) return { provider: 'google-drive', connected: false, rootFolderReady: false };
      await this.ensureFolders();
      return { provider: 'google-drive', connected: true, rootFolderReady: true };
    } catch (error) {
      if (error instanceof AppError && error.code === 'STORAGE_NOT_CONNECTED') {
        return { provider: 'google-drive', connected: false, rootFolderReady: false };
      }
      if (isAuthorizationFailure(error)) {
        return { provider: 'google-drive', connected: false, rootFolderReady: false };
      }
      throw new AppError('STORAGE_ERROR', 'Storage connection check failed.', 502, { cause: error });
    }
  }
}
