import { describe, expect, it } from 'vitest';
import {
  buildUploadFormData,
  fileFromDrop,
  fileFromInput,
  fileFromPaste,
  normalizeClipboardFile,
} from '../src/lib/client/upload-state';

function fileList(file: File): FileList {
  return { 0: file, length: 1, item: (index: number) => index === 0 ? file : null } as unknown as FileList;
}

describe('unified upload selection', () => {
  const file = new File(['report'], 'report.pdf', { type: 'application/pdf' });

  it('selects the file supplied by the file input', () => {
    expect(fileFromInput({ files: fileList(file) })).toBe(file);
  });

  it('selects the file supplied by drag and drop', () => {
    expect(fileFromDrop({ files: fileList(file) })).toBe(file);
  });

  it('selects and names an image supplied by paste', () => {
    const pasted = new File(['pixels'], 'image.png', { type: 'image/png' });
    const item = { type: 'image/png', getAsFile: () => pasted } as DataTransferItem;
    const selected = fileFromPaste({ 0: item, length: 1 });
    expect(selected).toBe(pasted);
    expect(normalizeClipboardFile(selected!, new Date(2026, 7, 24, 1, 25, 0)).name)
      .toBe('clipboard-2026-08-24-012500.png');
  });

  it('puts the selected File metadata and bytes into FormData', async () => {
    const body = buildUploadFormData(file);
    const uploaded = body.get('file');
    expect(uploaded).toBeInstanceOf(File);
    expect((uploaded as File).name).toBe(file.name);
    expect((uploaded as File).type).toBe(file.type);
    expect((uploaded as File).size).toBe(file.size);
    expect(await (uploaded as File).text()).toBe(await file.text());
    expect(body.get('category')).toBe('file');
  });
});
