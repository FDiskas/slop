/**
 * Classic image-forensics transforms implemented on raw pixel arrays.
 *
 *  - Noise residual: image minus a local 3×3 mean. Camera sensors leave
 *    uniform, fine-grained noise everywhere; generators often leave smooth,
 *    noise-free regions or structured texture.
 *  - Residual spectrum: diffusion and GAN decoders up-sample latents, which
 *    leaves periodic artefacts that show up as isolated bright peaks in the
 *    Fourier spectrum of the residual (Corvi et al., ICASSP 2023).
 *  - Error Level Analysis: difference between the image and a re-compressed
 *    copy; regions with a different compression history stand out.
 */

/** RGBA pixels, as in ImageData. */
export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/** A scalar value per pixel, row-major. */
export interface Field {
  values: Float32Array;
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

const RGBA = 4;
/** ITU-R BT.601 luma weights. */
const LUMA = [0.299, 0.587, 0.114] as const;

const emptyField = (width: number, height: number): Field => ({
  values: new Float32Array(width * height),
  width,
  height,
});

export function toGray({ data, width, height }: Pixels): Field {
  const gray = emptyField(width, height);
  for (let i = 0; i < width * height; i++) {
    const pixel = i * RGBA;
    gray.values[i] = LUMA[0] * data[pixel]! + LUMA[1] * data[pixel + 1]! + LUMA[2] * data[pixel + 2]!;
  }
  return gray;
}

/** High-pass residual: pixel minus mean of its 3×3 neighbourhood (border pixels stay 0). */
export function residual({ values, width, height }: Field): Field {
  const out = emptyField(width, height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const above = i - width;
      const below = i + width;
      const neighbours =
        values[above - 1]! +
        values[above]! +
        values[above + 1]! +
        values[i - 1]! +
        values[i + 1]! +
        values[below - 1]! +
        values[below]! +
        values[below + 1]!;
      out.values[i] = values[i]! - neighbours / 8;
    }
  }
  return out;
}

type ComplexBuffer = Float32Array | Float64Array;

function bitReversePermute(real: ComplexBuffer, imag: ComplexBuffer) {
  const n = real.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j]!, real[i]!];
      [imag[i], imag[j]] = [imag[j]!, imag[i]!];
    }
  }
}

/**
 * Forward radix-2 complex FFT, in place (`real.length` must be a power of two).
 * In-place on purpose: the 2-D spectrum runs it on every row and column.
 */
export function fftInPlace(real: ComplexBuffer, imag: ComplexBuffer) {
  const n = real.length;
  bitReversePermute(real, imag);
  for (let size = 2; size <= n; size <<= 1) {
    const half = size / 2;
    const angle = (-2 * Math.PI) / size;
    const stepReal = Math.cos(angle);
    const stepImag = Math.sin(angle);
    for (let start = 0; start < n; start += size) {
      let twiddleReal = 1;
      let twiddleImag = 0;
      for (let k = 0; k < half; k++) {
        const even = start + k;
        const odd = even + half;
        const productReal = real[odd]! * twiddleReal - imag[odd]! * twiddleImag;
        const productImag = real[odd]! * twiddleImag + imag[odd]! * twiddleReal;
        real[odd] = real[even]! - productReal;
        imag[odd] = imag[even]! - productImag;
        real[even] = real[even]! + productReal;
        imag[even] = imag[even]! + productImag;
        const nextReal = twiddleReal * stepReal - twiddleImag * stepImag;
        twiddleImag = twiddleReal * stepImag + twiddleImag * stepReal;
        twiddleReal = nextReal;
      }
    }
  }
}

/** 2-D FFT of a real N×N field; returns the fft-shifted log magnitude. */
export function logSpectrum(field: Field): Field {
  const n = field.width;
  const real = new Float64Array(n * n);
  const imag = new Float64Array(n * n);
  real.set(field.values);
  const lineReal = new Float64Array(n);
  const lineImag = new Float64Array(n);
  for (let y = 0; y < n; y++) {
    lineReal.set(real.subarray(y * n, y * n + n));
    lineImag.fill(0);
    fftInPlace(lineReal, lineImag);
    real.set(lineReal, y * n);
    imag.set(lineImag, y * n);
  }
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      lineReal[y] = real[y * n + x]!;
      lineImag[y] = imag[y * n + x]!;
    }
    fftInPlace(lineReal, lineImag);
    for (let y = 0; y < n; y++) {
      real[y * n + x] = lineReal[y]!;
      imag[y * n + x] = lineImag[y]!;
    }
  }
  const spectrum = emptyField(n, n);
  const half = n / 2;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      spectrum.values[((y + half) % n) * n + ((x + half) % n)] = Math.log1p(Math.hypot(real[i]!, imag[i]!));
    }
  }
  return spectrum;
}

export interface SpectrumResult {
  /** Square log-magnitude spectrum, DC at the centre. */
  spectrum: Field;
  /** Mean excess (in log-magnitude) of the strongest periodic peaks over their radial baseline. */
  peakScore: number;
  peaks: number;
}

const MIN_SPECTRUM_SIZE = 2;

/** Largest power of two ≤ min(width, height, maxSize), at least 2. */
export function spectrumSize(width: number, height: number, maxSize: number): number {
  let size = 1;
  while (size * 2 <= Math.min(width, height, maxSize)) size *= 2;
  return Math.max(size, MIN_SPECTRUM_SIZE);
}

function centralCrop(field: Field, size: number): Field {
  const left = Math.floor((field.width - size) / 2);
  const top = Math.floor((field.height - size) / 2);
  const crop = emptyField(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) crop.values[y * size + x] = field.values[(top + y) * field.width + left + x]!;
  }
  return crop;
}

/** Copy of a square field under a 2-D Hann window, which suppresses edge leakage. */
function hannWindowed(field: Field): Field {
  const n = field.width;
  const window = Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  const out = emptyField(n, n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) out.values[y * n + x] = field.values[y * n + x]! * window[x]! * window[y]!;
  }
  return out;
}

const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1]!;
};

/** Pixels this close to the centre lines carry DC / edge energy, not periodic artefacts. */
const BASELINE_AXIS_MARGIN = 1;
const PEAK_AXIS_MARGIN = 2;

const nearAxes = (point: Point, centre: number, margin: number) =>
  Math.abs(point.x - centre) <= margin || Math.abs(point.y - centre) <= margin;

/** Median log-magnitude per integer radius from the centre (DC cross excluded). */
export function radialMedian(spectrum: Field): number[] {
  const n = spectrum.width;
  const centre = n / 2;
  const buckets: number[][] = Array.from({ length: Math.ceil(Math.SQRT2 * centre) + 1 }, () => []);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (nearAxes({ x, y }, centre, BASELINE_AXIS_MARGIN)) continue;
      buckets[Math.round(Math.hypot(x - centre, y - centre))]!.push(spectrum.values[y * n + x]!);
    }
  }
  return buckets.map(median);
}

function isLocalMax(spectrum: Field, { x, y }: Point): boolean {
  const n = spectrum.width;
  const value = spectrum.values[y * n + x]!;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && spectrum.values[(y + dy) * n + x + dx]! > value) return false;
    }
  }
  return true;
}

/** Peaks closer to the centre than this fraction of N are low-frequency content. */
const MIN_PEAK_RADIUS_FRACTION = 1 / 32;
const MIN_PEAK_RADIUS = 4;

/** Excess over the radial baseline of every local maximum off the axes, strongest first. */
export function peakExcesses(spectrum: Field, baseline: readonly number[]): number[] {
  const n = spectrum.width;
  const centre = n / 2;
  const minRadius = Math.max(MIN_PEAK_RADIUS, n * MIN_PEAK_RADIUS_FRACTION);
  const excesses: number[] = [];
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const point = { x, y };
      if (nearAxes(point, centre, PEAK_AXIS_MARGIN)) continue; // axes carry edge / block artefacts
      const radius = Math.hypot(x - centre, y - centre);
      if (radius < minRadius || radius > centre || !isLocalMax(spectrum, point)) continue;
      excesses.push(spectrum.values[y * n + x]! - baseline[Math.round(radius)]!);
    }
  }
  return excesses.sort((a, b) => b - a);
}

/** Number of strongest peaks averaged into the peak score. */
const TOP_PEAKS = 4;
/** Excess (log-magnitude) above which a peak counts as periodic. */
const PEAK_THRESHOLD = 2;
const DEFAULT_SPECTRUM_SIZE = 512;

/**
 * Residual spectrum of the central N×N crop (N ≤ maxSize, power of two) taken
 * at native resolution, because resampling destroys the artefacts we look for.
 */
export function residualSpectrum(pixels: Pixels, maxSize = DEFAULT_SPECTRUM_SIZE): SpectrumResult {
  const size = spectrumSize(pixels.width, pixels.height, maxSize);
  const spectrum = logSpectrum(hannWindowed(residual(centralCrop(toGray(pixels), size))));
  const excesses = peakExcesses(spectrum, radialMedian(spectrum));
  const top = excesses.slice(0, TOP_PEAKS);
  const peakScore = top.length ? top.reduce((a, b) => a + b, 0) / top.length : 0;
  const peaks = excesses.filter((excess) => excess > PEAK_THRESHOLD).length;
  return { spectrum, peakScore, peaks };
}

// ---------- Rendering helpers ----------

type Rgb = [number, number, number];

const INFERNO: Rgb[] = [
  [0, 0, 4],
  [40, 11, 84],
  [101, 21, 110],
  [159, 42, 99],
  [212, 72, 66],
  [245, 125, 21],
  [250, 193, 39],
  [252, 255, 164],
];

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** Inferno colour map, 0 → black-purple, 1 → pale yellow. */
export function colormap(t: number): Rgb {
  const position = clamp01(t) * (INFERNO.length - 1);
  const index = Math.min(INFERNO.length - 2, Math.floor(position));
  const fraction = position - index;
  const from = INFERNO[index]!;
  const to = INFERNO[index + 1]!;
  const mix = (channel: 0 | 1 | 2) => from[channel] + (to[channel] - from[channel]) * fraction;
  return [mix(0), mix(1), mix(2)];
}

const grayscale = (t: number): Rgb => {
  const level = clamp01(t) * 255;
  return [level, level, level];
};

/** Percentile sample size: enough for a stable contrast stretch without sorting every pixel. */
const PERCENTILE_SAMPLES = 20_000;

function percentile(values: Float32Array, quantile: number): number {
  const step = Math.max(1, Math.floor(values.length / PERCENTILE_SAMPLES));
  const sample: number[] = [];
  for (let i = 0; i < values.length; i += step) sample.push(values[i]!);
  sample.sort((a, b) => a - b);
  return sample[Math.min(sample.length - 1, Math.floor(quantile * sample.length))] ?? 0;
}

/** Percentiles mapped to the darkest and brightest colour (contrast stretch). */
export interface ContrastRange {
  low: number;
  high: number;
}

const OPAQUE = 255;

function render(field: Field, range: ContrastRange, toRgb: (t: number) => Rgb): Uint8ClampedArray {
  const low = percentile(field.values, range.low);
  const span = percentile(field.values, range.high) - low || 1;
  const out = new Uint8ClampedArray(field.width * field.height * RGBA);
  for (let i = 0; i < field.values.length; i++) {
    const [red, green, blue] = toRgb((field.values[i]! - low) / span);
    const pixel = i * RGBA;
    out[pixel] = red;
    out[pixel + 1] = green;
    out[pixel + 2] = blue;
    out[pixel + 3] = OPAQUE;
  }
  return out;
}

/** RGBA heat map (inferno) with percentile-based contrast stretching. */
export const renderHeatmap = (field: Field, range: ContrastRange) => render(field, range, colormap);

/** RGBA grayscale with percentile-based contrast stretching. */
export const renderGrayscale = (field: Field, range: ContrastRange) => render(field, range, grayscale);

/** |residual| map, for visualising where sensor-like noise is present or missing. */
export function noiseField(pixels: Pixels): Field {
  const { values, width, height } = residual(toGray(pixels));
  return { values: values.map(Math.abs), width, height };
}

/** Per-pixel max channel difference between the original and a re-compressed copy. */
export function elaField(original: Pixels, recompressed: Pixels): Field {
  const out = emptyField(original.width, original.height);
  for (let i = 0; i < out.values.length; i++) {
    const pixel = i * RGBA;
    out.values[i] = Math.max(
      Math.abs(original.data[pixel]! - recompressed.data[pixel]!),
      Math.abs(original.data[pixel + 1]! - recompressed.data[pixel + 1]!),
      Math.abs(original.data[pixel + 2]! - recompressed.data[pixel + 2]!)
    );
  }
  return out;
}
