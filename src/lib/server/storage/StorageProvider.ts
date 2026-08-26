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

export interface InitializeUploadInput {
  name: string;
  mimeType: string;
  size: number;
  category: 'image' | 'file';
}

export interface UploadSession {
  uploadId: string;
  method: 'PUT' | 'POST';
  uploadUrl: string;
  headers?: Record<string, string>;
  expiresAt?: string;
  resumable: boolean;
  chunkSize: number;
}

export interface CompleteUploadInput {
  uploadId: string;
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
  initializeUpload(input: InitializeUploadInput): Promise<UploadSession>;
  completeUpload(input: CompleteUploadInput): Promise<StoredFile>;
  abortUpload?(uploadId: string): Promise<void>;
  uploadFile(input: UploadFileInput): Promise<StoredFile>;
  downloadFile(id: string): Promise<DownloadedFile>;
  createTextFile(input: CreateTextFileInput): Promise<StoredFile>;
  listFiles(limit: number): Promise<StoredFile[]>;
  getFileMetadata(id: string): Promise<StoredFile>;
  deleteFile(id: string): Promise<void>;
  checkConnection(): Promise<StorageStatus>;
}
