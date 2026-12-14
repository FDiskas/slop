import type { ForensicsReport } from './types';

/** Messages from the page to the detector worker. */
export type WorkerRequest =
  | { type: 'analyze'; id: number; file: Blob }
  /** Downloads and initialises every model so later analyses work offline. */
  | { type: 'preload' };

/** Messages from the detector worker to the page. */
export type WorkerResponse =
  | { type: 'progress'; modelId: string; loaded: number; total: number }
  | { type: 'model'; id: number; modelId: string; pAI: number; ms: number }
  | { type: 'model-error'; id: number; modelId: string; message: string }
  | { type: 'forensics'; id: number; report: ForensicsReport }
  | { type: 'forensics-error'; id: number; message: string }
  | { type: 'done'; id: number }
  | { type: 'preloaded'; ok: boolean; message?: string };

export type RunMessage = Extract<WorkerResponse, { id: number }>;

export function isRunMessage(message: WorkerResponse): message is RunMessage {
  return 'id' in message;
}
