/// <reference lib="webworker" />
/**
 * Canvas side of the forensic views: samples the decoded image and encodes
 * the scalar fields from forensics.ts as PNGs. Runs in the detector worker.
 */
import { elaField, noiseField, type Pixels, renderField, residualSpectrum } from './forensics';
import type { ForensicsReport } from './types';

/** ELA and the noise map are computed at most at this size (longest side). */
const MAX_VIEW_SIZE = 2048;
/** Spectrum crop size (power of two, native resolution). */
const SPECTRUM_SIZE = 512;
/** JPEG quality used for error-level analysis. */
const ELA_QUALITY = 0.9;

export interface CanvasSample {
  canvas: OffscreenCanvas;
  pixels: ImageData;
}

export function sampleCanvas(
  source: CanvasImageSource,
  [sx, sy, sw, sh]: [number, number, number, number],
  [dw, dh]: [number, number]
): CanvasSample {
  const canvas = new OffscreenCanvas(dw, dh);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas is not available');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
  return { canvas, pixels: ctx.getImageData(0, 0, dw, dh) };
}

async function toPng(data: Uint8ClampedArray, width: number, height: number): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')?.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

function largestPowerOfTwo(limit: number): number {
  let n = 1;
  while (n * 2 <= limit) n *= 2;
  return n;
}

async function spectrumView(bitmap: ImageBitmap) {
  const n = largestPowerOfTwo(Math.min(bitmap.width, bitmap.height, SPECTRUM_SIZE));
  const x = Math.floor((bitmap.width - n) / 2);
  const y = Math.floor((bitmap.height - n) / 2);
  const crop = sampleCanvas(bitmap, [x, y, n, n], [n, n]).pixels as Pixels;
  const result = residualSpectrum(crop, SPECTRUM_SIZE);
  const png = await toPng(renderField(result.spectrum, result.n, result.n, 0.02, 0.9995), result.n, result.n);
  return { result, png };
}

async function recompressAsJpeg(canvas: OffscreenCanvas, width: number, height: number): Promise<ImageData> {
  const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: ELA_QUALITY });
  const bitmap = await createImageBitmap(jpeg);
  try {
    return sampleCanvas(bitmap, [0, 0, width, height], [width, height]).pixels;
  } finally {
    bitmap.close();
  }
}

export async function computeForensics(bitmap: ImageBitmap): Promise<ForensicsReport> {
  const spectrum = await spectrumView(bitmap);

  const scale = Math.min(1, MAX_VIEW_SIZE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const { canvas, pixels } = sampleCanvas(bitmap, [0, 0, bitmap.width, bitmap.height], [w, h]);
  const recompressed = await recompressAsJpeg(canvas, w, h);

  return {
    ela: await toPng(renderField(elaField(pixels, recompressed), w, h, 0, 0.995), w, h),
    noise: await toPng(renderField(noiseField(pixels), w, h, 0, 0.99, true), w, h),
    spectrum: spectrum.png,
    spectralPeakScore: spectrum.result.peakScore,
    spectralPeaks: spectrum.result.peaks,
    analyzedSize: spectrum.result.n,
  };
}
