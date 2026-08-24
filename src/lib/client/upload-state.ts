export function fileFromInput(input: Pick<HTMLInputElement, 'files'>): File | null {
  return input.files?.[0] ?? null;
}

export function fileFromDrop(dataTransfer: Pick<DataTransfer, 'files'> | null): File | null {
  return dataTransfer?.files?.[0] ?? null;
}

export function fileFromPaste(items: ArrayLike<DataTransferItem> | null): File | null {
  if (!items) return null;
  const image = Array.from(items).find((item) => item.type.startsWith('image/'));
  return image?.getAsFile() ?? null;
}

export function clipboardFilename(mimeType: string, date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const extensionValue = mimeType.split('/')[1]?.toLowerCase() || 'png';
  const extension = extensionValue === 'jpeg' ? 'jpg' : extensionValue.replace(/[^a-z0-9]+/g, '') || 'png';
  return `clipboard-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.${extension}`;
}

export function normalizeClipboardFile(file: File, date = new Date()): File {
  if (file.name && file.name !== 'image.png' && file.name !== 'blob') return file;
  return new File([file], clipboardFilename(file.type, date), {
    type: file.type,
    lastModified: date.getTime(),
  });
}

export function buildUploadFormData(file: File): FormData {
  const body = new FormData();
  body.append('file', file, file.name);
  body.append('category', file.type.startsWith('image/') ? 'image' : 'file');
  return body;
}

export function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}
