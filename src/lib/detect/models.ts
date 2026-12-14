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

/** Where models run and who hears about their download progress. */
export interface ModelRuntime {
  device: string;
  onProgress?: ProgressFn;
}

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
export function loadModel(info: ModelInfo, { device, onProgress }: ModelRuntime): Promise<LoadedModel> {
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
const RGB_CHANNELS = 3;
const MAX_CHANNEL_VALUE = 255;
/** Input size of processors that don't declare one. */
const DEFAULT_PROCESSOR_SIZE = 224;

/** Community Forensics preprocessing: shortest edge → 440, centre-crop 384, CLIP normalisation. */
export async function preprocessCommunityForensics(source: ImageSource): Promise<Tensor> {
  const scale = CF_SHORT_EDGE / Math.min(source.width, source.height);
  const width = Math.max(CF_INPUT, Math.floor(source.width * scale));
  const height = Math.max(CF_INPUT, Math.floor(source.height * scale));
  const resized = (await source.resize(width, height)).rgb();
  const left = Math.floor((resized.width - CF_INPUT) / 2);
  const top = Math.floor((resized.height - CF_INPUT) / 2);
  const crop = await resized.crop([left, top, left + CF_INPUT - 1, top + CF_INPUT - 1]);
  const plane = CF_INPUT * CF_INPUT;
  const normalized = new Float32Array(RGB_CHANNELS * plane);
  for (let pixel = 0; pixel < plane; pixel++) {
    for (let channel = 0; channel < RGB_CHANNELS; channel++) {
      const value = crop.data[pixel * crop.channels + channel]! / MAX_CHANNEL_VALUE;
      normalized[channel * plane + pixel] = (value - CLIP_MEAN[channel]!) / CLIP_STD[channel]!;
    }
  }
  return new Tensor('float32', normalized, [1, RGB_CHANNELS, CF_INPUT, CF_INPUT]);
}

export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** Softmax probability of the label that means "AI-generated". */
export function aiProbability(logits: readonly number[], id2label: Record<string, string>): number {
  const aiIndex = Number(Object.entries(id2label).find(([, label]) => /artificial|fake|\bai\b/i.test(label))?.[0] ?? 0);
  const max = Math.max(...logits);
  const exponentials = logits.map((logit) => Math.exp(logit - max));
  return exponentials[aiIndex]! / exponentials.reduce((a, b) => a + b, 0);
}

async function scoreCommunityForensics({ model }: LoadedModel, source: ImageSource): Promise<number> {
  const out = await model({ pixel_values: await preprocessCommunityForensics(source) });
  return sigmoid(out.logits.data[0] as number);
}

async function scoreWithProcessor({ model, processor }: LoadedModel, source: ImageSource): Promise<number> {
  if (!processor) throw new Error('Processor not loaded');
  // Pre-resize to the processor's square input so its own (low-quality) resize is a no-op.
  const size = (processor.image_processor as { size?: { width?: number; height?: number } } | undefined)?.size;
  const image = (
    await source.resize(size?.width ?? DEFAULT_PROCESSOR_SIZE, size?.height ?? DEFAULT_PROCESSOR_SIZE)
  ).rgb();
  const out = await model(await processor(image));
  const id2label = (model.config as { id2label?: Record<string, string> }).id2label ?? {};
  return aiProbability(Array.from(out.logits.data as Float32Array), id2label);
}

const SCORERS: Record<ModelInfo['preprocess'], (model: LoadedModel, source: ImageSource) => Promise<number>> = {
  'community-forensics': scoreCommunityForensics,
  processor: scoreWithProcessor,
};

/** Loads the model if needed and returns its AI probability for `source`, with the inference time. */
export async function runModel(info: ModelInfo, source: ImageSource, runtime: ModelRuntime): Promise<ModelResult> {
  const loaded = await loadModel(info, runtime);
  const started = performance.now();
  const pAI = await SCORERS[info.preprocess](loaded, source);
  return { id: info.id, pAI, ms: performance.now() - started };
}
