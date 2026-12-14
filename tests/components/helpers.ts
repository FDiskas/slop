import type { AnalysisDeps } from '@/lib/analysis/use-image-analysis';
import { EMPTY_C2PA } from '@/lib/detect/c2pa-summary';
import type { WorkerResponse } from '@/lib/detect/protocol';
import type { C2paReport, MetadataReport } from '@/lib/detect/types';

/** A promise the test resolves or rejects when it wants. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Analysis side effects under test control: every call is recorded and answered by the test. */
export function fakeDeps() {
  const metadata = deferred<MetadataReport>();
  const c2pa = deferred<C2paReport>();
  const workers: { file: File; send: (m: WorkerResponse) => void; unsubscribed: boolean }[] = [];
  const revoked: string[] = [];
  let previews = 0;
  const deps: AnalysisDeps = {
    readMetadata: () => metadata.promise,
    readC2pa: () => c2pa.promise,
    runWorker: (file, onMessage) => {
      const worker = { file, send: onMessage, unsubscribed: false };
      workers.push(worker);
      return () => {
        worker.unsubscribed = true;
      };
    },
    createPreviewUrl: () => `blob:preview-${++previews}`,
    revokePreviewUrl: (url) => revoked.push(url),
  };
  return { deps, metadata, c2pa, workers, revoked, noC2pa: () => c2pa.resolve({ ...EMPTY_C2PA }) };
}

export const AI_METADATA: MetadataReport = {
  format: 'png',
  width: 1024,
  height: 1024,
  hasC2paPayload: false,
  fields: [{ group: 'PNG tEXt', key: 'parameters', value: 'a cat, Steps: 20, Sampler: Euler' }],
  generation: { tool: 'Stable Diffusion WebUI (AUTOMATIC1111)', text: 'a cat, Steps: 20, Sampler: Euler' },
  signals: [
    {
      id: 'gen-params',
      title: 'Embedded generation parameters from Stable Diffusion WebUI (AUTOMATIC1111)',
      direction: 'ai',
      strength: 'conclusive',
      source: 'png',
    },
  ],
};

export const imageFile = (name = 'cat.png', type = 'image/png') => new File([new Uint8Array(2048)], name, { type });
