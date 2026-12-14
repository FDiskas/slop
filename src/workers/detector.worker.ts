/// <reference lib="webworker" />
/**
 * Runs everything pixel-heavy off the main thread: the neural detectors
 * (transformers.js + ONNX Runtime Web) and the forensic transforms.
 * Nothing is uploaded: models are fetched once from the Hugging Face Hub,
 * cached by the browser, and run locally.
 */
import { env, RawImage } from '@huggingface/transformers';
import { computeForensics, sampleCanvas } from '../lib/detect/forensics-render';
import { MODELS } from '../lib/detect/model-info';
import { type ImageSource, loadModel, type ModelRuntime, type ProgressFn, runModel } from '../lib/detect/models';
import { ortWasmPaths } from '../lib/detect/ort-assets';
import type { WorkerRequest, WorkerResponse } from '../lib/detect/protocol';

declare const self: DedicatedWorkerGlobalScope;

const MAX_THREADS = 4;
const UNDECODABLE =
  'This browser cannot decode the image (e.g. HEIC outside Safari). Convert it to JPEG or PNG for pixel analysis.';

function configureRuntime() {
  env.allowLocalModels = false;
  env.useBrowserCache = true;
  const onnx = env.backends.onnx as { wasm?: Record<string, unknown>; versions?: { web?: string } } | undefined;
  const wasm = onnx?.wasm;
  if (!wasm) return;
  const browser = { userAgent: navigator.userAgent, hasWebGpu: 'gpu' in navigator };
  wasm.wasmPaths = ortWasmPaths(self.location.href, browser, onnx.versions?.web ?? '');
  // Threads need cross-origin isolation (COOP/COEP headers, see nginx.conf).
  wasm.numThreads = self.crossOriginIsolated ? Math.min(MAX_THREADS, navigator.hardwareConcurrency || 1) : 1;
}

configureRuntime();

const post = (message: WorkerResponse) => self.postMessage(message);
const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
const reportProgress: ProgressFn = (modelId, loaded, total) => post({ type: 'progress', modelId, loaded, total });
const RUNTIME: ModelRuntime = { device: 'wasm', onProgress: reportProgress };

/** Lets each detector sample the image at exactly its input size, using the browser's high-quality resampler. */
function bitmapSource(bitmap: ImageBitmap): ImageSource {
  return {
    width: bitmap.width,
    height: bitmap.height,
    async resize(width, height) {
      const small = await createImageBitmap(bitmap, {
        resizeWidth: width,
        resizeHeight: height,
        resizeQuality: 'high',
      });
      try {
        const { pixels } = sampleCanvas(small, { x: 0, y: 0, width, height }, { width, height });
        return new RawImage(pixels.data, width, height, 4);
      } finally {
        small.close();
      }
    },
  };
}

async function runForensics(id: number, bitmap: ImageBitmap) {
  try {
    post({ type: 'forensics', id, report: await computeForensics(bitmap) });
  } catch (e) {
    post({ type: 'forensics-error', id, message: errorMessage(e) });
  }
}

async function runDetectors(id: number, bitmap: ImageBitmap) {
  const source = bitmapSource(bitmap);
  for (const model of MODELS) {
    try {
      const result = await runModel(model, source, RUNTIME);
      post({ type: 'model', id, modelId: model.id, pAI: result.pAI, ms: result.ms });
    } catch (e) {
      post({ type: 'model-error', id, modelId: model.id, message: errorMessage(e) });
    }
  }
}

async function analyze(id: number, file: Blob) {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    post({ type: 'forensics-error', id, message: UNDECODABLE });
    for (const model of MODELS) post({ type: 'model-error', id, modelId: model.id, message: UNDECODABLE });
    post({ type: 'done', id });
    return;
  }
  try {
    await runForensics(id, bitmap);
    await runDetectors(id, bitmap);
  } finally {
    bitmap.close();
    post({ type: 'done', id });
  }
}

async function preload() {
  try {
    for (const model of MODELS) await loadModel(model, RUNTIME);
    post({ type: 'preloaded', ok: true });
  } catch (e) {
    post({ type: 'preloaded', ok: false, message: errorMessage(e) });
  }
}

/** One job at a time: the models are large and share one WASM runtime. */
let queue: Promise<void> = Promise.resolve();

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  const job = request.type === 'analyze' ? () => analyze(request.id, request.file) : preload;
  queue = queue.then(job).catch((e) => console.error(e));
};
