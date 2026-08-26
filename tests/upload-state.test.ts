import { describe, expect, it } from 'vitest';
import {
  buildUploadFormData,
  filesFromDrop,
  filesFromInput,
  filesFromPaste,
  normalizeClipboardFiles,
  selectUploadStrategy,
  validateClientFile,
} from '../src/lib/client/upload-state';

function fileList(files: File[]): FileList {
  return {
    ...Object.fromEntries(files.map((file, index) => [index, file])),
    length: files.length,
    item: (index: number) => files[index] ?? null,
  } as unknown as FileList;
}

describe('unified multiple-file selection', () => {
  const report = new File(['report'], 'report.pdf', { type: 'application/pdf' });
  const data = new File(['data'], 'data.zip', { type: 'application/zip' });

  it('selects every file supplied by the file input', () => {
    expect(filesFromInput({ files: fileList([report, data]) })).toEqual([report, data]);
  });

  it('selects every file supplied by drag and drop', () => {
    expect(filesFromDrop({ files: fileList([report, data]) })).toEqual([report, data]);
  });

  it('selects only images supplied by paste and gives generic images safe names', () => {
    const pasted = new File(['pixels'], 'clipboard.png', { type: 'image/png' });
    const textItem = { type: 'text/plain', getAsFile: () => null } as DataTransferItem;
    const imageItem = { type: 'image/png', getAsFile: () => pasted } as DataTransferItem;
    const selected = filesFromPaste({ 0: textItem, 1: imageItem, length: 2 });
    expect(selected).toEqual([pasted]);
    expect(normalizeClipboardFiles(selected, new Date(2026, 7, 24, 1, 25, 0))[0]?.name)
      .toBe('clipboard-2026-08-24-012500.png');
  });

  it('puts the exact selected File metadata and bytes into FormData', async () => {
    const body = buildUploadFormData(report);
    const uploaded = body.get('file');
    expect(uploaded).toBeInstanceOf(File);
    expect((uploaded as File).name).toBe(report.name);
    expect((uploaded as File).type).toBe(report.type);
    expect((uploaded as File).size).toBe(report.size);
    expect(await (uploaded as File).text()).toBe(await report.text());
    expect(body.get('category')).toBe('file');
  });

  it('selects small versus resumable strategy at the configured boundary', () => {
    expect(selectUploadStrategy(4_000_000, 4_000_000)).toBe('small');
    expect(selectUploadStrategy(4_000_001, 4_000_000)).toBe('resumable');
  });

  it('validates empty files, maximum size, and MIME availability', () => {
    expect(validateClientFile(new File([], 'empty.txt', { type: 'text/plain' }), 100)).toMatch(/empty/);
    expect(validateClientFile(new File(['large'], 'large.txt', { type: 'text/plain' }), 2)).toMatch(/maximum/);
    expect(validateClientFile(new File(['x'], 'unknown'), 100)).toMatch(/MIME/);
    expect(validateClientFile(report, 100)).toBeNull();
  });
});
