export class ApiClientError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { Accept: 'application/json', ...init.headers },
    credentials: 'same-origin',
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiClientError('INVALID_RESPONSE', 'The server returned an invalid response.');
  }
  if (!response.ok) {
    const error = (payload as { error?: { code?: string; message?: string } }).error;
    throw new ApiClientError(error?.code ?? 'REQUEST_FAILED', error?.message ?? 'The request failed.');
  }
  return payload as T;
}

export function showToast(message: string, kind: 'success' | 'error' = 'success'): void {
  window.dispatchEvent(new CustomEvent('work-capture:toast', { detail: { message, kind } }));
}

export function refreshRecentFiles(): void {
  window.dispatchEvent(new Event('work-capture:refresh'));
}
