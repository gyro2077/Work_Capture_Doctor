import { describe, expect, it, vi } from 'vitest';
import { UploadQueue } from '../src/lib/client/upload-queue';

const makeFile = (name: string) => new File([name], name, { type: 'text/plain' });

describe('upload queue', () => {
  it('never exceeds the configured concurrency and drains queued files', async () => {
    let active = 0;
    let maximumActive = 0;
    const releases: Array<() => void> = [];
    const queue = new UploadQueue(
      [makeFile('one.txt'), makeFile('two.txt'), makeFile('three.txt'), makeFile('four.txt')],
      {
        concurrency: 2,
        createId: (() => { let value = 0; return () => String(++value); })(),
        worker: async () => {
          active += 1;
          maximumActive = Math.max(maximumActive, active);
          await new Promise<void>((resolve) => releases.push(resolve));
          active -= 1;
        },
      },
    );
    const completion = queue.start();
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases.shift()?.();
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases.shift()?.();
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases.splice(0).forEach((release) => release());
    await completion;
    expect(maximumActive).toBe(2);
    expect(queue.snapshot().every((item) => item.status === 'completed')).toBe(true);
  });

  it('cancels one active file without canceling the rest of the queue', async () => {
    const queue = new UploadQueue([makeFile('cancel.txt'), makeFile('keep.txt')], {
      concurrency: 2,
      createId: (() => { let value = 0; return () => String(++value); })(),
      worker: (file, { signal }) => file.name === 'cancel.txt'
        ? new Promise<void>((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Canceled', 'AbortError'))))
        : Promise.resolve(),
    });
    const completion = queue.start();
    queue.cancel('1');
    await completion;
    expect(queue.snapshot().map((item) => item.status)).toEqual(['canceled', 'completed']);
  });
});
