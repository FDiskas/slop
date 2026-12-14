import { describe, expect, test } from 'bun:test';
import { DetectorClient } from '@/lib/detect/client';
import { isRunMessage, type WorkerRequest, type WorkerResponse } from '@/lib/detect/protocol';

/** Stands in for the detector worker: records requests, lets the test reply. */
class FakeWorker {
  onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  readonly requests: WorkerRequest[] = [];
  postMessage(request: WorkerRequest) {
    this.requests.push(request);
  }
  reply(message: WorkerResponse) {
    this.onmessage?.({ data: message } as MessageEvent<WorkerResponse>);
  }
}

function setup() {
  const workers: FakeWorker[] = [];
  const client = new DetectorClient(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker as unknown as Worker;
  });
  return { client, workers };
}

const blob = new Blob(['x']);

describe('protocol', () => {
  test('a message with an id belongs to a run', () => {
    expect(isRunMessage({ type: 'done', id: 1 })).toBe(true);
  });

  test.each<WorkerResponse>([
    { type: 'progress', modelId: 'm', loaded: 0, total: 1 },
    { type: 'preloaded', ok: true },
  ])('a $type message does not belong to a run', (message) => {
    expect(isRunMessage(message)).toBe(false);
  });
});

describe('DetectorClient', () => {
  test('creates the worker lazily, once', () => {
    const { client, workers } = setup();
    expect(workers).toHaveLength(0);
    client.analyze(blob, () => {});
    client.analyze(blob, () => {});
    expect(workers).toHaveLength(1);
    expect(workers[0]!.requests.map((r) => r.type === 'analyze' && r.id)).toEqual([1, 2]);
  });

  test('routes messages to the run they belong to, plus shared progress', () => {
    const { client, workers } = setup();
    const first: WorkerResponse[] = [];
    const second: WorkerResponse[] = [];
    client.analyze(blob, (m) => first.push(m));
    client.analyze(blob, (m) => second.push(m));
    const worker = workers[0]!;
    worker.reply({ type: 'model', id: 2, modelId: 'm', pAI: 0.4, ms: 5 });
    worker.reply({ type: 'progress', modelId: 'm', loaded: 1, total: 2 });
    worker.reply({ type: 'done', id: 1 });
    expect(first.map((m) => m.type)).toEqual(['progress', 'done']);
    expect(second.map((m) => m.type)).toEqual(['model', 'progress']);
  });

  test('stops listening after done or unsubscribe', () => {
    const { client, workers } = setup();
    const received: WorkerResponse[] = [];
    client.analyze(blob, (m) => received.push(m));
    const unsubscribe = client.analyze(blob, (m) => received.push(m));
    const worker = workers[0]!;
    worker.reply({ type: 'done', id: 1 });
    unsubscribe();
    worker.reply({ type: 'progress', modelId: 'm', loaded: 1, total: 1 });
    expect(received).toEqual([{ type: 'done', id: 1 }]);
  });

  test('preload resolves on success and reports progress', async () => {
    const { client, workers } = setup();
    const progress: number[] = [];
    const done = client.preload((m) => progress.push(m.loaded));
    const worker = workers[0]!;
    expect(worker.requests).toEqual([{ type: 'preload' }]);
    worker.reply({ type: 'progress', modelId: 'm', loaded: 7, total: 10 });
    worker.reply({ type: 'preloaded', ok: true });
    await done;
    expect(progress).toEqual([7]);
  });

  test('preload rejects with the worker message', async () => {
    const { client, workers } = setup();
    const done = client.preload();
    workers[0]!.reply({ type: 'preloaded', ok: false, message: 'quota exceeded' });
    await expect(done).rejects.toThrow('quota exceeded');
  });

  test('a crashed worker is replaced on the next request', () => {
    const { client, workers } = setup();
    client.analyze(blob, () => {});
    const original = console.error;
    console.error = () => {};
    workers[0]!.onerror?.(new Event('error'));
    console.error = original;
    client.analyze(blob, () => {});
    expect(workers).toHaveLength(2);
  });
});
