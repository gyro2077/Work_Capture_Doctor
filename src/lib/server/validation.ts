import { z } from 'zod';
import { AppError } from './errors';

export const noteSchema = z.object({
  title: z.string().trim().min(1, 'Title is required.').max(200, 'Title is too long.'),
  content: z.string().trim().min(1, 'Content is required.').max(1_000_000, 'Content is too long.'),
}).strict();

export const uploadFieldsSchema = z.object({
  title: z.string().trim().max(200).optional(),
  category: z.enum(['image', 'file']).optional(),
});

const mimeTypeSchema = z.string().trim().min(1).max(255).regex(
  /^[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]*\/[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]*$/,
  'A valid MIME type is required.',
).refine((value) => value !== 'application/vnd.google-apps.folder', 'Folder uploads are not supported.');

export const initializeUploadSchema = z.object({
  filename: z.string().trim().min(1, 'Filename is required.').max(1024, 'Filename is too long.'),
  mimeType: mimeTypeSchema,
  size: z.number().int().positive('The selected file is empty.'),
}).strict();

export const completeUploadSchema = z.object({
  uploadId: z.string().trim().min(32).max(4096),
}).strict();

export function sanitizeFilename(input: string): string {
  const basename = input.replace(/\\/g, '/').split('/').pop() ?? '';
  const cleaned = basename
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .trim();
  const safe = cleaned || 'untitled-file';
  if (safe.length <= 180) return safe;
  const dot = safe.lastIndexOf('.');
  const extension = dot > 0 && safe.length - dot <= 16 ? safe.slice(dot) : '';
  return `${safe.slice(0, 180 - extension.length)}${extension}`;
}

export function slugifyTitle(input: string): string {
  const value = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return value || 'note';
}

export function assertFileSize(size: number, maximumBytes: number): void {
  if (size === 0) throw new AppError('FILE_EMPTY', 'The selected file is empty.', 400);
  if (size > maximumBytes) {
    throw new AppError('FILE_TOO_LARGE', `The maximum configured file size is ${maximumBytes} bytes.`, 413);
  }
}

export function assertUploadFile(value: unknown, maximumBytes: number): asserts value is File {
  if (!(value instanceof File)) {
    throw new AppError('FILE_REQUIRED', 'A file is required.', 400);
  }
  if (!mimeTypeSchema.safeParse(value.type).success) {
    throw new AppError('FILE_TYPE_REQUIRED', 'The file MIME type is required.', 400);
  }
  assertFileSize(value.size, maximumBytes);
}

export function assertStorageFileId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{10,256}$/.test(value)) {
    throw new AppError('INVALID_INPUT', 'The file identifier is invalid.', 400);
  }
}

export function formatNoteFilename(title: string, date = new Date()): string {
  const stamp = date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `${slugifyTitle(title)}-${stamp}.md`;
}
