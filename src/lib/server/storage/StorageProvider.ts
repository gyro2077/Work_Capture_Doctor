export type CaptureType = 'note' | 'image' | 'file';

export interface StoredFile {
  id: string;
  name: string;
  type: CaptureType;
  mimeType: string;
  size: number | null;
  createdAt: string;
  webViewLink: string | null;
}

export interface DownloadedFile {
  metadata: StoredFile;
  content: ReadableStream<Uint8Array>;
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
  downloadFile(id: string): Promise<DownloadedFile>;
  createTextFile(input: CreateTextFileInput): Promise<StoredFile>;
  listFiles(limit: number): Promise<StoredFile[]>;
  getFileMetadata(id: string): Promise<StoredFile>;
  deleteFile(id: string): Promise<void>;
  checkConnection(): Promise<StorageStatus>;
}
