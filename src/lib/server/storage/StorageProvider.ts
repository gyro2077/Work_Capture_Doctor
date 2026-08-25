export type CaptureType = 'note' | 'image' | 'file';

export interface StoredFile {
  id: string;
  name: string;
  type: CaptureType;
  mimeType: string;
  size: number | null;
  createdAt: string;
  webViewLink: string | null;
  downloadUrl: string | null;
}

export interface UploadFileInput {
  name: string;
  mimeType: string;
  content: Buffer;
  category: 'image' | 'file';
}

export interface CreateTextFileInput {
  name: string;
  content: string;
}

export interface StorageStatus {
  provider: string;
  connected: boolean;
  rootFolderReady: boolean;
}

export interface StorageProvider {
  ensureFolders(): Promise<void>;
  uploadFile(input: UploadFileInput): Promise<StoredFile>;
  createTextFile(input: CreateTextFileInput): Promise<StoredFile>;
  listRecentFiles(limit: number): Promise<StoredFile[]>;
  checkConnection(): Promise<StorageStatus>;
}
