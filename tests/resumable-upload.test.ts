import { describe, expect, it } from 'vitest';
import {
  isRetryableUploadStatus,
  parseUploadedRange,
  retryDelayMilliseconds,
  uploadResumableFile,
  type UploadTransport,
} from '../src/lib/client/resumable-upload';

describe('resumable upload policy', () => {
  it('reads the provider-confirmed byte offset from a Range response', () => {
    expect(parseUploadedRange('bytes=0-524287')).toBe(524_288);
    expect(parseUploadedRange('0-262143')).toBe(262_144);
    expect(parseUploadedRange(null)).toBe(0);
  });

  it('retries only rate limits and transient server errors', () => {
    expect(isRetryableUploadStatus(429)).toBe(true);
    expect(isRetryableUploadStatus(500)).toBe(true);
    expect(isRetryableUploadStatus(503)).toBe(true);
    expect(isRetryableUploadStatus(400)).toBe(false);
    expect(isRetryableUploadStatus(403)).toBe(false);
  });

  it('uses bounded exponential backoff', () => {
    expect([0, 1, 2, 3, 10].map(retryDelayMilliseconds)).toEqual([500, 1_000, 2_000, 4_000, 8_000]);
  });

  it('simulates a transient failure, confirms the provider offset, and resumes', async () => {
    const requests: string[] = [];
    const responses = [
      { status: 503, responseText: '', range: null },
      { status: 308, responseText: '', range: null },
      { status: 308, responseText: '', range: 'bytes=0-3' },
      { status: 201, responseText: '{}', range: null },
    ];
    const transport: UploadTransport = async (request) => {
      requests.push(request.headers?.['Content-Range'] ?? 'missing');
      const response = responses.shift();
      if (!response) throw new Error('Unexpected transport request');
      return response;
    };
    const progress: number[] = [];
    const file = new File(['12345678'], 'eight.bin', { type: 'application/octet-stream' });
    await uploadResumableFile(file, {
      session: {
        id: 'signed-upload-id',
        mode: 'resumable',
        method: 'PUT',
        uploadUrl: 'https://www.googleapis.com/upload/session-test',
        chunkSize: 4,
      },
      maximumRetries: 3,
      signal: new AbortController().signal,
      onProgress: (uploaded) => progress.push(uploaded),
      wait: async () => undefined,
      transport,
    });
    expect(requests).toEqual([
      'bytes 0-3/8',
      'bytes */8',
      'bytes 0-3/8',
      'bytes 4-7/8',
    ]);
    expect(progress.at(-1)).toBe(8);
  });
});
