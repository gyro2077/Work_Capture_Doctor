import { getEnv } from '../env';
import type { StorageProvider } from './StorageProvider';
import { GoogleDriveProvider } from './google-drive';

let provider: StorageProvider | undefined;

export function getStorageProvider(): StorageProvider {
  if (provider) return provider;
  switch (getEnv().STORAGE_PROVIDER) {
    case 'google-drive':
      provider = new GoogleDriveProvider();
      return provider;
  }
}

export type {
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
