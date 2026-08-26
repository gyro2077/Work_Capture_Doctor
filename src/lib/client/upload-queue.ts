export type UploadStatus = 'queued' | 'initializing' | 'uploading' | 'paused' | 'completed' | 'failed' | 'canceled';

export interface UploadQueueItem {
  id: string;
  file: File;
  status: UploadStatus;
  uploadedBytes: number;
  error?: string;
  uploadId?: string;
  expiresAt?: string;
}

export interface UploadWorkerContext {
  signal: AbortSignal;
  update(patch: Partial<Pick<UploadQueueItem, 'status' | 'uploadedBytes' | 'error' | 'uploadId' | 'expiresAt'>>): void;
}

export type UploadWorker = (file: File, context: UploadWorkerContext) => Promise<void>;

interface UploadQueueOptions {
  concurrency: number;
  worker: UploadWorker;
  onChange?: (items: readonly UploadQueueItem[]) => void;
  createId?: () => string;
}

function abortError(): Error {
  return new DOMException('The upload was canceled.', 'AbortError');
}

export class UploadQueue {
  private readonly items: UploadQueueItem[];
  private readonly controllers = new Map<string, AbortController>();
  private readonly concurrency: number;
  private readonly worker: UploadWorker;
  private readonly onChange?: (items: readonly UploadQueueItem[]) => void;
  private active = 0;
  private completion: Promise<void> | null = null;
  private resolveCompletion: (() => void) | null = null;

  constructor(files: File[], options: UploadQueueOptions) {
    if (!Number.isInteger(options.concurrency) || options.concurrency < 1) {
      throw new Error('Upload concurrency must be a positive integer.');
    }
    const createId = options.createId ?? (() => crypto.randomUUID());
    this.items = files.map((file) => ({
      id: createId(),
      file,
      status: 'queued',
      uploadedBytes: 0,
    }));
    this.concurrency = options.concurrency;
    this.worker = options.worker;
    this.onChange = options.onChange;
  }

  snapshot(): readonly UploadQueueItem[] {
    return this.items.map((item) => ({ ...item }));
  }

  start(): Promise<void> {
    if (this.completion) return this.completion;
    this.completion = new Promise((resolve) => {
      this.resolveCompletion = resolve;
    });
    this.emit();
    this.pump();
    return this.completion;
  }

  cancel(id: string): void {
    const item = this.items.find((candidate) => candidate.id === id);
    if (!item || ['completed', 'failed', 'canceled'].includes(item.status)) return;
    const controller = this.controllers.get(id);
    if (controller) {
      controller.abort();
    } else {
      item.status = 'canceled';
      item.error = undefined;
      this.emit();
      this.pump();
    }
  }

  private emit(): void {
    this.onChange?.(this.snapshot());
  }

  private update(item: UploadQueueItem, patch: Partial<UploadQueueItem>): void {
    Object.assign(item, patch);
    this.emit();
  }

  private pump(): void {
    while (this.active < this.concurrency) {
      const item = this.items.find((candidate) => candidate.status === 'queued');
      if (!item) break;
      void this.run(item);
    }
    if (this.active === 0 && !this.items.some((item) => item.status === 'queued')) {
      this.resolveCompletion?.();
      this.resolveCompletion = null;
    }
  }

  private async run(item: UploadQueueItem): Promise<void> {
    this.active += 1;
    const controller = new AbortController();
    this.controllers.set(item.id, controller);
    this.update(item, { status: 'initializing', error: undefined });
    try {
      await this.worker(item.file, {
        signal: controller.signal,
        update: (patch) => this.update(item, patch),
      });
      if (controller.signal.aborted) throw abortError();
      this.update(item, { status: 'completed', uploadedBytes: item.file.size, error: undefined });
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
        this.update(item, { status: 'canceled', error: undefined });
      } else {
        this.update(item, {
          status: 'failed',
          error: error instanceof Error ? error.message : 'Upload failed.',
        });
      }
    } finally {
      this.controllers.delete(item.id);
      this.active -= 1;
      this.pump();
    }
  }
}
