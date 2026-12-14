import {
  AutoModelForImageClassification,
  AutoProcessor,
  type PreTrainedModel,
  type Processor,
  type RawImage,
  Tensor,
} from '@huggingface/transformers';
import type { ModelInfo, ModelResult } from './types';

export { MODELS } from './model-info';

export type ProgressFn = (modelId: string, loaded: number, total: number) => void;

interface LoadedModel {
  model: PreTrainedModel;
  processor?: Processor;
}

interface DownloadEvent {
  status: string;
  file?: string;
  loaded?: number;
  total?: number;
}

type FromPretrainedOptions = NonNullable<Parameters<typeof AutoModelForImageClassification.from_pretrained>[1]>;

/** Sums per-file download progress into one figure per model. */
export function progressAggregator(modelId: string, onProgress?: ProgressFn) {
  const files = new Map<string, { loaded: number; total: number }>();
  return (event: DownloadEvent) => {
    if (event.status !== 'progress' || !event.file || !event.total) return;
    files.set(event.file, { loaded: event.loaded ?? 0, total: event.total });
    let loaded = 0;
    let total = 0;
    for (const f of files.values()) {
      loaded += f.loaded;
      total += f.total;
    }
    onProgress?.(modelId, loaded, total);
  };
}

const cache = new Map<string, Promise<LoadedModel>>();

/** Loads (and memoises) a model; files come from the browser cache after the first download. */
export function loadModel(info: ModelInfo, device: string, onProgress?: ProgressFn): Promise<LoadedModel> {
  const cached = cache.get(info.id);
  if (cached) return cached;
  const promise = (async () => {
    const model = await AutoModelForImageClassification.from_pretrained(info.repo, {
      dtype: info.dtype,
      device,
      progress_callback: progressAggregator(info.id, onProgress),
    } as FromPretrainedOptions);
    const processor = info.preprocess === 'processor' ? await AutoProcessor.from_pretrained(info.repo) : undefined;
    onProgress?.(info.id, 1, 1);
    return { model, processor };
  })();
  promise.catch(() => cache.delete(info.id));
  cache.set(info.id, promise);
  return promise;
}

/**
 * An image the detectors can sample at any size. Resizing is delegated so that
 * each environment can use its best resampler: `createImageBitmap` with
 * `resizeQuality: "high"` in the browser (transformers.js' own canvas resize is
 * low quality and aliases badly on large downscales) and antialiased sharp in Bun.
 */
export interface ImageSource {
  width: number;
  height: number;
  resize(width: number, height: number): Promise<RawImage>;
}

/** Lanczos (antialiased) in transformers.js' resampling table. */
const LANCZOS = 1;

/** Wraps a RawImage, resizing with antialiased Lanczos via sharp (used by scripts running on Bun). */
export function rawImageSource(img: RawImage): ImageSource {
  return {
    width: img.width,
    height: img.height,
    resize: (w, h) => img.resize(w, h, { resample: LANCZOS } as Parameters<RawImage['resize']>[2]),
  };
}

const CF_INPUT = 384;
const CF_SHORT_EDGE = 440;
const CLIP_MEAN = [0.48145466, 0.4578275, 0.40821073] as const;
const CLIP_STD = [0.26862954, 0.26130258, 0.27577711] as const;

/** Community Forensics preprocessing: shortest edge → 440, centre-crop 384, CLIP normalisation. */
export async function preprocessCommunityForensics(src: ImageSource): Promise<Tensor> {
  const S = CF_INPUT;
  const scale = CF_SHORT_EDGE / Math.min(src.width, src.height);
  const width = Math.max(S, Math.floor(src.width * scale));
  const height = Math.max(S, Math.floor(src.height * scale));
  const resized = (await src.resize(width, height)).rgb();
  const left = Math.floor((resized.width - S) / 2);
  const top = Math.floor((resized.height - S) / 2);
  const crop = await resized.crop([left, top, left + S - 1, top + S - 1]);
  const out = new Float32Array(3 * S * S);
  for (let i = 0; i < S * S; i++) {
    for (let c = 0; c < 3; c++) {
      out[c * S * S + i] = (crop.data[i * crop.channels + c]! / 255 - CLIP_MEAN[c]!) / CLIP_STD[c]!;
    }
  }
  return new Tensor('float32', out, [1, 3, S, S]);
}

export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** Softmax probability of the label that means "AI-generated". */
export function aiProbability(logits: readonly number[], id2label: Record<string, string>): number {
  const aiIndex = Number(Object.entries(id2label).find(([, label]) => /artificial|fake|\bai\b/i.test(label))?.[0] ?? 0);
  const max = Math.max(...logits);
  const exps = logits.map((l) => Math.exp(l - max));
  return exps[aiIndex]! / exps.reduce((a, b) => a + b, 0);
}

async function scoreCommunityForensics({ model }: LoadedModel, src: ImageSource): Promise<number> {
  const out = await model({ pixel_values: await preprocessCommunityForensics(src) });
  return sigmoid(out.logits.data[0] as number);
}

async function scoreWithProcessor({ model, processor }: LoadedModel, src: ImageSource): Promise<number> {
  if (!processor) throw new Error('Processor not loaded');
  // Pre-resize to the processor's square input so its own (low-quality) resize is a no-op.
  const size = (processor.image_processor as { size?: { width?: number; height?: number } } | undefined)?.size;
  const image = (await src.resize(size?.width ?? 224, size?.height ?? 224)).rgb();
  const out = await model(await processor(image));
  const id2label = (model.config as { id2label?: Record<string, string> }).id2label ?? {};
  return aiProbability(Array.from(out.logits.data as Float32Array), id2label);
}

export async function runModel(
  info: ModelInfo,
  src: ImageSource,
  device: string,
  onProgress?: ProgressFn
): Promise<ModelResult> {
  const loaded = await loadModel(info, device, onProgress);
  const started = performance.now();
  const pAI =
    info.preprocess === 'community-forensics'
      ? await scoreCommunityForensics(loaded, src)
      : await scoreWithProcessor(loaded, src);
  return { id: info.id, pAI, ms: performance.now() - started };
}
