import { Readable } from 'node:stream';
import { google, type drive_v3 } from 'googleapis';
import { createOAuthClient } from '../auth';
import { getEnv } from '../env';
import { AppError } from '../errors';
import { logger } from '../logger';
import { getStorageRefreshToken } from '../storage-credentials';
import type {
  CaptureType,
  CompleteUploadInput,
  CreateTextFileInput,
  DownloadedFile,
  InitializeUploadInput,
  StorageProvider,
  StorageStatus,
  StoredFile,
  UploadSession,
  UploadFileInput,
} from './StorageProvider';
import { createUploadSessionToken, verifyUploadSessionToken } from '../upload-session';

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

function isNotFound(error: unknown): boolean {
  const value = error as { code?: unknown; response?: { status?: unknown } };
  return value?.code === 404 || value?.response?.status === 404;
}

export class GoogleDriveProvider implements StorageProvider {
  private folderPromise: Promise<FolderIds> | undefined;

  private async getOAuthClient(): Promise<ReturnType<typeof createOAuthClient>> {
    const refreshToken = await getStorageRefreshToken();
    if (!refreshToken) {
      throw new AppError('STORAGE_NOT_CONNECTED', 'Storage is not connected.', 503);
    }
    const oauthClient = createOAuthClient();
    oauthClient.setCredentials({ refresh_token: refreshToken });
    return oauthClient;
  }

  private async getDriveClient(): Promise<drive_v3.Drive> {
    return google.drive({ version: 'v3', auth: await this.getOAuthClient() });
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

  private async getManagedFile(
    drive: drive_v3.Drive,
    folders: FolderIds,
    id: string,
  ): Promise<StoredFile> {
    try {
      const result = await drive.files.get({
        fileId: id,
        fields: 'id,name,mimeType,size,createdTime,webViewLink,parents,trashed',
      });
      const file = result.data;
      const folder = FOLDERS.find((name) => file.parents?.includes(folders[name]));
      if (file.trashed || !file.id || !file.name || !folder) {
        throw new AppError('FILE_NOT_FOUND', 'The requested file was not found.', 404);
      }
      return {
        id: file.id,
        name: file.name,
        type: mapType(folder),
        mimeType: file.mimeType ?? 'application/octet-stream',
        size: file.size ? Number(file.size) : null,
        createdAt: file.createdTime ?? new Date(0).toISOString(),
        webViewLink: file.webViewLink ?? null,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (isAuthorizationFailure(error)) {
        throw new AppError('STORAGE_NOT_CONNECTED', 'Storage authorization is invalid or expired.', 503);
      }
      if (isNotFound(error)) {
        throw new AppError('FILE_NOT_FOUND', 'The requested file was not found.', 404);
      }
      throw new AppError('STORAGE_ERROR', 'File metadata could not be loaded.', 502, { cause: error });
    }
  }

  async ensureFolders(): Promise<void> {
    await this.getFolders();
  }

  async initializeUpload(input: InitializeUploadInput): Promise<UploadSession> {
    try {
      const [oauthClient, drive, folders] = await Promise.all([
        this.getOAuthClient(),
        this.getDriveClient(),
        this.getFolders(),
      ]);
      const generated = await drive.files.generateIds({ count: 1, space: 'drive', type: 'files' });
      const fileId = generated.data.ids?.[0];
      if (!fileId) {
        throw new AppError('UPLOAD_INITIALIZATION_FAILED', 'Storage could not initialize the upload.', 502);
      }
      const accessToken = (await oauthClient.getAccessToken()).token;
      if (!accessToken) {
        throw new AppError('STORAGE_NOT_CONNECTED', 'Storage authorization is invalid or expired.', 503);
      }
      const folder = input.category === 'image' ? 'Images' : 'Files';
      const endpoint = new URL('https://www.googleapis.com/upload/drive/v3/files');
      endpoint.searchParams.set('uploadType', 'resumable');
      endpoint.searchParams.set('fields', 'id,name,mimeType,size,createdTime,webViewLink,parents');
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': input.mimeType,
          'X-Upload-Content-Length': String(input.size),
        },
        body: JSON.stringify({
          id: fileId,
          name: input.name,
          parents: [folders[folder]],
          appProperties: { workCaptureType: mapType(folder) },
        }),
      });
      const uploadUrl = response.headers.get('location');
      if (!response.ok || !uploadUrl) {
        throw new AppError('UPLOAD_INITIALIZATION_FAILED', 'Storage could not initialize the upload.', 502);
      }
      const session = createUploadSessionToken({
        provider: 'google-drive',
        fileId,
        name: input.name,
        mimeType: input.mimeType,
        size: input.size,
        category: input.category,
      });
      logger.info('UPLOAD', 'Resumable upload initialized');
      return {
        uploadId: session.token,
        method: 'PUT',
        uploadUrl,
        expiresAt: session.expiresAt,
        resumable: true,
        chunkSize: getEnv().UPLOAD_CHUNK_SIZE,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (isAuthorizationFailure(error)) {
        throw new AppError('STORAGE_NOT_CONNECTED', 'Storage authorization is invalid or expired.', 503);
      }
      throw new AppError('UPLOAD_INITIALIZATION_FAILED', 'Storage could not initialize the upload.', 502, { cause: error });
    }
  }

  async completeUpload(input: CompleteUploadInput): Promise<StoredFile> {
    const expected = verifyUploadSessionToken(input.uploadId);
    try {
      const result = await this.getFileMetadata(expected.fileId);
      if (
        result.name !== expected.name
        || result.mimeType !== expected.mimeType
        || result.size !== expected.size
        || result.type !== expected.category
      ) {
        throw new AppError('UPLOAD_INCOMPLETE', 'The uploaded file could not be verified.', 409);
      }
      logger.info('UPLOAD', 'Resumable upload verified');
      return result;
    } catch (error) {
      if (error instanceof AppError && error.code === 'FILE_NOT_FOUND') {
        throw new AppError('UPLOAD_INCOMPLETE', 'The upload has not completed in storage.', 409);
      }
      throw error;
    }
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
        fields: 'id,name,mimeType,size,createdTime,webViewLink',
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

  async getFileMetadata(id: string): Promise<StoredFile> {
    const [drive, folders] = await Promise.all([this.getDriveClient(), this.getFolders()]);
    return this.getManagedFile(drive, folders, id);
  }

  async downloadFile(id: string): Promise<DownloadedFile> {
    const [drive, folders] = await Promise.all([this.getDriveClient(), this.getFolders()]);
    const metadata = await this.getManagedFile(drive, folders, id);
    if (metadata.mimeType.startsWith('application/vnd.google-apps.')) {
      throw new AppError('DOWNLOAD_FAILED', 'This storage-native file cannot be downloaded directly.', 422);
    }
    try {
      const result = await drive.files.get(
        { fileId: id, alt: 'media' },
        { responseType: 'stream' },
      );
      const nodeStream = result.data as unknown as Readable;
      return {
        metadata,
        content: Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>,
      };
    } catch (error) {
      if (isAuthorizationFailure(error)) {
        throw new AppError('STORAGE_NOT_CONNECTED', 'Storage authorization is invalid or expired.', 503);
      }
      if (isNotFound(error)) {
        throw new AppError('FILE_NOT_FOUND', 'The requested file was not found.', 404);
      }
      throw new AppError('DOWNLOAD_FAILED', 'The file could not be downloaded.', 502, { cause: error });
    }
  }

  async deleteFile(id: string): Promise<void> {
    const [drive, folders] = await Promise.all([this.getDriveClient(), this.getFolders()]);
    await this.getManagedFile(drive, folders, id);
    try {
      await drive.files.delete({ fileId: id });
    } catch (error) {
      if (isAuthorizationFailure(error)) {
        throw new AppError('STORAGE_NOT_CONNECTED', 'Storage authorization is invalid or expired.', 503);
      }
      if (isNotFound(error)) {
        throw new AppError('FILE_NOT_FOUND', 'The requested file was not found.', 404);
      }
      throw new AppError('DELETE_FAILED', 'The file could not be deleted.', 502, { cause: error });
    }
  }

  createTextFile(input: CreateTextFileInput): Promise<StoredFile> {
    return this.createFile(
      input.name,
      'text/markdown',
      Buffer.from(input.content, 'utf8'),
      'Notes',
    );
  }

  async listFiles(limit: number): Promise<StoredFile[]> {
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 30);
    try {
      const [drive, folders] = await Promise.all([this.getDriveClient(), this.getFolders()]);
      const groups = await Promise.all(FOLDERS.map(async (folder) => {
        const result = await drive.files.list({
          q: `'${escapeDriveQuery(folders[folder])}' in parents and trashed = false`,
          orderBy: 'createdTime desc',
          pageSize: safeLimit,
          fields: 'files(id,name,mimeType,size,createdTime,webViewLink)',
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
