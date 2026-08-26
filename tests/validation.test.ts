import { describe, expect, it } from 'vitest';
import {
  assertFileSize,
  assertStorageFileId,
  assertUploadFile,
  noteSchema,
  sanitizeFilename,
} from '../src/lib/server/validation';

describe('sanitizeFilename', () => {
  it('removes path traversal and unsafe filename characters', () => {
    expect(sanitizeFilename('../../secret:<report>?.pdf')).toBe('secret--report--.pdf');
    expect(sanitizeFilename('..\\..\\photo.png')).toBe('photo.png');
  });

  it('provides a safe fallback', () => {
    expect(sanitizeFilename('../...')).toBe('untitled-file');
  });
});

describe('note validation', () => {
  it('accepts a valid note and rejects empty content', () => {
    expect(noteSchema.safeParse({ title: 'Daily note', content: 'Done.' }).success).toBe(true);
    expect(noteSchema.safeParse({ title: 'Daily note', content: '   ' }).success).toBe(false);
  });
});

describe('upload validation', () => {
  it('accepts the configured maximum and rejects larger files', () => {
    expect(() => assertFileSize(4_000_000, 4_000_000)).not.toThrow();
    expect(() => assertFileSize(4_000_001, 4_000_000)).toThrow(/4000000 bytes/);
  });

  it('rejects a missing or empty upload', () => {
    expect(() => assertUploadFile(null, 4_000_000)).toThrow(/required/);
    expect(() => assertUploadFile(new File([], 'empty.txt', { type: 'text/plain' }), 4_000_000)).toThrow(/empty/);
  });
});

describe('storage file identifier validation', () => {
  it('accepts Google Drive IDs and rejects path or query injection', () => {
    expect(() => assertStorageFileId('1EsgwHf8JmYVzqAyP3muy53PFKyw-eZpT')).not.toThrow();
    expect(() => assertStorageFileId('../secret')).toThrow(/identifier/);
    expect(() => assertStorageFileId('file?id=token')).toThrow(/identifier/);
  });
});
