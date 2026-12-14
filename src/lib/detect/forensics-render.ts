/// <reference lib="webworker" />
/**
 * Canvas side of the forensic views: samples the decoded image and encodes
 * the scalar fields from forensics.ts as PNGs. Runs in the detector worker.
 */
import {
  type ContrastRange,
  elaField,
  noiseField,
  type Pixels,
  renderGrayscale,
  renderHeatmap,
  residualSpectrum,
  spectrumSize,
} from './forensics';
import type { ForensicsReport } from './types';

/** ELA and the noise map are computed at most at this size (longest side). */
const MAX_VIEW_SIZE = 2048;
/** Spectrum crop size (power of two, native resolution). */
const SPECTRUM_SIZE = 512;
/** JPEG quality used for error-level analysis. */
const ELA_QUALITY = 0.9;
/** Contrast stretch per view: the spectrum needs a wide range to show isolated peaks. */
const CONTRAST: Record<'spectrum' | 'ela' | 'noise', ContrastRange> = {
  spectrum: { low: 0.02, high: 0.9995 },
  ela: { low: 0, high: 0.995 },
  noise: { low: 0, high: 0.99 },
};

export interface CanvasSample {
  canvas: OffscreenCanvas;
  pixels: ImageData;
}

export interface Size {
  width: number;
  height: number;
}

export interface Region extends Size {
  x: number;
  y: number;
}

/** Draws `region` of `source` scaled to `size` with high-quality resampling, and reads the pixels back. */
export function sampleCanvas(source: CanvasImageSource, region: Region, size: Size): CanvasSample {
  const canvas = new OffscreenCanvas(size.width, size.height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('2D canvas is not available');
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, region.x, region.y, region.width, region.height, 0, 0, size.width, size.height);
  return { canvas, pixels: context.getImageData(0, 0, size.width, size.height) };
}

async function toPng(rgba: Uint8ClampedArray, { width, height }: Size): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const image = new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, width, height);
  canvas.getContext('2d')?.putImageData(image, 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

async function spectrumView(bitmap: ImageBitmap) {
  const size = spectrumSize(bitmap.width, bitmap.height, SPECTRUM_SIZE);
  const square = { width: size, height: size };
  const region = { x: Math.floor((bitmap.width - size) / 2), y: Math.floor((bitmap.height - size) / 2), ...square };
  const crop = sampleCanvas(bitmap, region, square).pixels as Pixels;
  const result = residualSpectrum(crop, SPECTRUM_SIZE);
  const png = await toPng(renderHeatmap(result.spectrum, CONTRAST.spectrum), square);
  return { result, png };
}

async function recompressAsJpeg(canvas: OffscreenCanvas, size: Size): Promise<ImageData> {
  const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: ELA_QUALITY });
  const bitmap = await createImageBitmap(jpeg);
  try {
    return sampleCanvas(bitmap, { x: 0, y: 0, ...size }, size).pixels;
  } finally {
    bitmap.close();
  }
}

/** The bitmap's size scaled down to fit MAX_VIEW_SIZE. */
function viewSize({ width, height }: Size): Size {
  const scale = Math.min(1, MAX_VIEW_SIZE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export async function computeForensics(bitmap: ImageBitmap): Promise<ForensicsReport> {
  const spectrum = await spectrumView(bitmap);
  const size = viewSize(bitmap);
  const { canvas, pixels } = sampleCanvas(bitmap, { x: 0, y: 0, width: bitmap.width, height: bitmap.height }, size);
  const recompressed = await recompressAsJpeg(canvas, size);

  return {
    ela: await toPng(renderHeatmap(elaField(pixels, recompressed), CONTRAST.ela), size),
    noise: await toPng(renderGrayscale(noiseField(pixels), CONTRAST.noise), size),
    spectrum: spectrum.png,
    spectralPeakScore: spectrum.result.peakScore,
    spectralPeaks: spectrum.result.peaks,
    analyzedSize: spectrum.result.spectrum.width,
  };
}
