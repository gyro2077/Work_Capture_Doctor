import { ApiClientError } from './api';
import { buildUploadFormData } from './upload-state';

export interface ResumableUploadSession {
  id: string;
  mode: 'resumable';
  method: 'PUT' | 'POST';
  uploadUrl: string;
  headers?: Record<string, string>;
  chunkSize: number;
  expiresAt?: string;
}

interface UploadProgressOptions {
  signal: AbortSignal;
  onProgress: (uploadedBytes: number) => void;
}

interface ResumableUploadOptions extends UploadProgressOptions {
  session: ResumableUploadSession;
  maximumRetries: number;
  onState?: (state: 'uploading' | 'paused') => void;
  wait?: (milliseconds: number) => Promise<void>;
  transport?: UploadTransport;
}

export interface UploadTransportResult {
  status: number;
  responseText: string;
  range: string | null;
}

export interface UploadTransportRequest {
  url: string;
  method: string;
  body?: XMLHttpRequestBodyInit | null;
  headers?: Record<string, string>;
  signal: AbortSignal;
  onUploadProgress?: (loaded: number) => void;
}

export type UploadTransport = (input: UploadTransportRequest) => Promise<UploadTransportResult>;

function makeAbortError(): DOMException {
  return new DOMException('The upload was canceled.', 'AbortError');
}

const xhrRequest: UploadTransport = (input) => {
  return new Promise((resolve, reject) => {
    if (input.signal.aborted) {
      reject(makeAbortError());
      return;
    }
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    const cleanup = () => input.signal.removeEventListener('abort', abort);
    xhr.open(input.method, input.url, true);
    xhr.responseType = 'text';
    for (const [name, value] of Object.entries(input.headers ?? {})) xhr.setRequestHeader(name, value);
    if (input.onUploadProgress) {
      xhr.upload.addEventListener('progress', (event) => input.onUploadProgress?.(event.loaded));
    }
    xhr.addEventListener('load', () => {
      cleanup();
      resolve({
        status: xhr.status,
        responseText: xhr.responseText,
        range: xhr.getResponseHeader('Range'),
      });
    });
    xhr.addEventListener('error', () => {
      cleanup();
      reject(new ApiClientError('NETWORK_ERROR', 'The upload connection was interrupted.'));
    });
    xhr.addEventListener('abort', () => {
      cleanup();
      reject(makeAbortError());
    });
    input.signal.addEventListener('abort', abort, { once: true });
    xhr.send(input.body ?? null);
  });
};

export function parseUploadedRange(range: string | null): number {
  if (!range) return 0;
  const match = /(?:bytes=)?\s*\d+-(\d+)/i.exec(range);
  return match ? Number(match[1]) + 1 : 0;
}

export function isRetryableUploadStatus(status: number): boolean {
  return status === 429 || status >= 500 && status <= 599;
}

export function retryDelayMilliseconds(attempt: number): number {
  return Math.min(500 * 2 ** Math.max(0, attempt), 8_000);
}

async function queryUploadedBytes(
  session: ResumableUploadSession,
  totalBytes: number,
  signal: AbortSignal,
  transport: UploadTransport,
): Promise<number> {
  const result = await transport({
    url: session.uploadUrl,
    method: session.method,
    headers: {
      ...session.headers,
      'Content-Range': `bytes */${totalBytes}`,
    },
    signal,
  });
  if (result.status === 200 || result.status === 201) return totalBytes;
  if (result.status === 308) return parseUploadedRange(result.range);
  if (result.status === 404) {
    throw new ApiClientError('UPLOAD_SESSION_EXPIRED', 'The upload session expired. Start the upload again.');
  }
  throw new ApiClientError('UPLOAD_STATUS_FAILED', 'The resumable upload status could not be checked.');
}

export async function uploadResumableFile(file: File, options: ResumableUploadOptions): Promise<void> {
  let start = 0;
  const wait = options.wait ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
  const transport = options.transport ?? xhrRequest;
  while (start < file.size) {
    const chunkStart = start;
    const end = Math.min(chunkStart + options.session.chunkSize, file.size);
    const chunk = file.slice(chunkStart, end);
    let attempt = 0;
    while (true) {
      if (options.signal.aborted) throw makeAbortError();
      options.onState?.('uploading');
      try {
        const result = await transport({
          url: options.session.uploadUrl,
          method: options.session.method,
          headers: {
            ...options.session.headers,
            'Content-Type': file.type,
            'Content-Range': `bytes ${chunkStart}-${end - 1}/${file.size}`,
          },
          body: chunk,
          signal: options.signal,
          onUploadProgress: (loaded) => options.onProgress(Math.min(chunkStart + loaded, file.size)),
        });
        if (result.status === 200 || result.status === 201) {
          options.onProgress(file.size);
          return;
        }
        if (result.status === 308) {
          const confirmed = parseUploadedRange(result.range);
          if (confirmed <= chunkStart) {
            throw new ApiClientError(
              'UPLOAD_STATUS_FAILED',
              'Storage did not confirm the uploaded byte range.',
            );
          }
          start = confirmed;
          options.onProgress(start);
          break;
        }
        if (!isRetryableUploadStatus(result.status)) {
          throw new ApiClientError('UPLOAD_FAILED', `Storage rejected the upload with HTTP ${result.status}.`);
        }
      } catch (error) {
        if (options.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) throw error;
        if (error instanceof ApiClientError && error.code === 'UPLOAD_FAILED') throw error;
      }

      if (attempt >= options.maximumRetries) {
        throw new ApiClientError('UPLOAD_FAILED', 'The upload could not continue after several attempts.');
      }
      options.onState?.('paused');
      try {
        const confirmed = await queryUploadedBytes(options.session, file.size, options.signal, transport);
        options.onProgress(confirmed);
        if (confirmed >= file.size) return;
        if (confirmed !== chunkStart) {
          start = confirmed;
          break;
        }
      } catch (error) {
        if (options.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) throw error;
        if (error instanceof ApiClientError && error.code === 'UPLOAD_SESSION_EXPIRED') throw error;
      }
      await wait(retryDelayMilliseconds(attempt));
      attempt += 1;
    }
  }
}

export async function uploadSmallFile(file: File, options: UploadProgressOptions): Promise<void> {
  const result = await xhrRequest({
    url: '/api/upload',
    method: 'POST',
    body: buildUploadFormData(file),
    signal: options.signal,
    onUploadProgress: (loaded) => options.onProgress(Math.min(loaded, file.size)),
  });
  let payload: { error?: { code?: string; message?: string } } = {};
  try {
    payload = JSON.parse(result.responseText) as typeof payload;
  } catch {
    // The status still determines success; invalid error payloads use a safe fallback.
  }
  if (result.status < 200 || result.status >= 300) {
    throw new ApiClientError(
      payload.error?.code ?? 'UPLOAD_FAILED',
      payload.error?.message ?? 'The file could not be uploaded.',
    );
  }
  options.onProgress(file.size);
}
