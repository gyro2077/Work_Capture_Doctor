import { describe, expect, it } from 'vitest';
import {
  MAX_FILE_SIZE,
  assertFileSize,
  isAllowedEmail,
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

describe('file size validation', () => {
  it('accepts the maximum and rejects values above 25 MB', () => {
    expect(() => assertFileSize(MAX_FILE_SIZE)).not.toThrow();
    expect(() => assertFileSize(MAX_FILE_SIZE + 1)).toThrow(/25 MB/);
    expect(() => assertFileSize(0)).toThrow(/empty/);
  });
});

describe('allowed email validation', () => {
  it('matches case-insensitively but rejects another account', () => {
    expect(isAllowedEmail('Owner@Example.com', 'owner@example.com')).toBe(true);
    expect(isAllowedEmail('other@example.com', 'owner@example.com')).toBe(false);
  });
});
