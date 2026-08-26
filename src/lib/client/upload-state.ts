export type UploadStrategy = 'small' | 'resumable';

export function filesFromInput(input: Pick<HTMLInputElement, 'files'>): File[] {
  return input.files ? Array.from(input.files) : [];
}

export function filesFromDrop(dataTransfer: Pick<DataTransfer, 'files'> | null): File[] {
  return dataTransfer?.files ? Array.from(dataTransfer.files) : [];
}

export function filesFromPaste(items: ArrayLike<DataTransferItem> | null): File[] {
  if (!items) return [];
  return Array.from(items)
    .filter((item) => item.type.startsWith('image/'))
    .flatMap((item) => {
      const file = item.getAsFile();
      return file ? [file] : [];
    });
}

export function clipboardFilename(mimeType: string, date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const extensionValue = mimeType.split('/')[1]?.toLowerCase() || 'png';
  const extension = extensionValue === 'jpeg' ? 'jpg' : extensionValue.replace(/[^a-z0-9]+/g, '') || 'png';
  return `clipboard-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.${extension}`;
}

export function normalizeClipboardFile(file: File, date = new Date()): File {
  if (file.name && !['image.png', 'clipboard.png', 'blob'].includes(file.name.toLowerCase())) return file;
  return new File([file], clipboardFilename(file.type, date), {
    type: file.type,
    lastModified: date.getTime(),
  });
}

export function normalizeClipboardFiles(files: File[], date = new Date()): File[] {
  return files.map((file, index) => normalizeClipboardFile(file, new Date(date.getTime() + index * 1000)));
}

export function buildUploadFormData(file: File): FormData {
  const body = new FormData();
  body.append('file', file, file.name);
  body.append('category', file.type.startsWith('image/') ? 'image' : 'file');
  return body;
}

export function selectUploadStrategy(size: number, smallUploadMaximum: number): UploadStrategy {
  return size <= smallUploadMaximum ? 'small' : 'resumable';
}

export function validateClientFile(file: File, maximumBytes: number): string | null {
  if (file.size === 0) return 'The file is empty.';
  if (file.size > maximumBytes) return `The file exceeds the configured maximum of ${formatFileSize(maximumBytes)}.`;
  if (!file.type.trim()) return 'The browser could not determine this file MIME type.';
  return null;
}

export function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 ** 2) return `${(size / 1024).toFixed(1)} KB`;
  if (size < 1024 ** 3) return `${(size / 1024 ** 2).toFixed(1)} MB`;
  if (size < 1024 ** 4) return `${(size / 1024 ** 3).toFixed(2)} GB`;
  return `${(size / 1024 ** 4).toFixed(2)} TB`;
}
