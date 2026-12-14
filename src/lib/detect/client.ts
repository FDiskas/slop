import { isRunMessage, type WorkerRequest, type WorkerResponse } from './protocol';

/** Path of the separately-bundled worker (see build.ts and the dev route in src/index.ts). */
export const WORKER_PATH = 'detector.worker.js';

type Listener = (message: WorkerResponse) => void;
type WorkerFactory = () => Worker;

const defaultFactory: WorkerFactory = () => new Worker(new URL(WORKER_PATH, document.baseURI), { type: 'module' });

/**
 * Thin RPC layer over the detector worker. The worker is created lazily and
 * shared; each analysis gets an id so concurrent runs can be told apart.
 */
export class DetectorClient {
  private worker: Worker | null = null;
  private readonly listeners = new Set<Listener>();
  private nextId = 1;

  constructor(private readonly createWorker: WorkerFactory = defaultFactory) {}

  private get instance(): Worker {
    if (!this.worker) {
      const worker = this.createWorker();
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        for (const listener of this.listeners) listener(event.data);
      };
      worker.onerror = (event) => {
        console.error('Detector worker failed', event);
        this.worker = null;
      };
      this.worker = worker;
    }
    return this.worker;
  }

  private send(request: WorkerRequest) {
    this.instance.postMessage(request);
  }

  /** Analyses `file`; `onMessage` receives this run's messages plus model download progress. Returns an unsubscribe function. */
  analyze(file: Blob, onMessage: Listener): () => void {
    const id = this.nextId++;
    const listener: Listener = (message) => {
      if (message.type === 'progress' || (isRunMessage(message) && message.id === id)) onMessage(message);
      if (message.type === 'done' && message.id === id) this.listeners.delete(listener);
    };
    this.listeners.add(listener);
    this.send({ type: 'analyze', id, file });
    return () => this.listeners.delete(listener);
  }

  /** Downloads every model; resolves when the worker reports back. */
  preload(onProgress?: (message: Extract<WorkerResponse, { type: 'progress' }>) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const listener: Listener = (message) => {
        if (message.type === 'progress') onProgress?.(message);
        if (message.type !== 'preloaded') return;
        this.listeners.delete(listener);
        if (message.ok) resolve();
        else reject(new Error(message.message ?? 'Model download failed'));
      };
      this.listeners.add(listener);
      this.send({ type: 'preload' });
    });
  }
}

export const detectorClient = new DetectorClient();
