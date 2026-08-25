import { describe, expect, it } from 'vitest';
import { contentDisposition } from '../src/lib/server/download';

describe('download response headers', () => {
  it('builds a safe attachment header with UTF-8 support', () => {
    const header = contentDisposition('résumé "2026"\r\n.pdf');
    expect(header).toContain('attachment; filename=');
    expect(header).toContain("filename*=UTF-8''");
    expect(header).not.toContain('\r');
    expect(header).not.toContain('\n');
  });
});
