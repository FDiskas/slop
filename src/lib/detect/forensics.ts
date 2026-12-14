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

export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export function toGray(p: Pixels): Float32Array {
  const n = p.width * p.height;
  const g = new Float32Array(n);
  const d = p.data;
  for (let i = 0; i < n; i++) g[i] = 0.299 * d[i * 4]! + 0.587 * d[i * 4 + 1]! + 0.114 * d[i * 4 + 2]!;
  return g;
}

/** High-pass residual: pixel minus mean of its 3×3 neighbourhood. */
export function residual(g: Float32Array, w: number, h: number): Float32Array {
  const r = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const s =
        g[i - w - 1]! + g[i - w]! + g[i - w + 1]! + g[i - 1]! + g[i + 1]! + g[i + w - 1]! + g[i + w]! + g[i + w + 1]!;
      r[i] = g[i]! - s / 8;
    }
  }
  return r;
}

/** In-place iterative radix-2 complex FFT. */
export function fft(re: Float32Array | Float64Array, im: Float32Array | Float64Array, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b]! * cr - im[b]! * ci;
        const ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/** 2-D FFT of a real N×N signal; returns fft-shifted log magnitude. */
export function logSpectrum(sig: Float32Array, n: number): Float32Array {
  const re = new Float64Array(n * n);
  const im = new Float64Array(n * n);
  re.set(sig);
  const rr = new Float64Array(n);
  const ri = new Float64Array(n);
  for (let y = 0; y < n; y++) {
    rr.set(re.subarray(y * n, y * n + n));
    ri.fill(0);
    fft(rr, ri);
    re.set(rr, y * n);
    im.set(ri, y * n);
  }
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      rr[y] = re[y * n + x]!;
      ri[y] = im[y * n + x]!;
    }
    fft(rr, ri);
    for (let y = 0; y < n; y++) {
      re[y * n + x] = rr[y]!;
      im[y * n + x] = ri[y]!;
    }
  }
  const out = new Float32Array(n * n);
  const h = n / 2;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const mag = Math.log1p(Math.hypot(re[i]!, im[i]!));
      out[((y + h) % n) * n + ((x + h) % n)] = mag;
    }
  }
  return out;
}

export interface SpectrumResult {
  n: number;
  spectrum: Float32Array;
  /** Mean excess (in log-magnitude) of the strongest periodic peaks over their radial baseline. */
  peakScore: number;
  peaks: number;
}

/** Largest power of two ≤ min(width, height, maxN), at least 2. */
export function spectrumSize(width: number, height: number, maxN: number): number {
  let n = 1;
  while (n * 2 <= Math.min(width, height, maxN)) n *= 2;
  return Math.max(n, 2);
}

function centralCrop(gray: Float32Array, width: number, height: number, n: number): Float32Array {
  const ox = Math.floor((width - n) / 2);
  const oy = Math.floor((height - n) / 2);
  const crop = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) crop[y * n + x] = gray[(oy + y) * width + ox + x]!;
  return crop;
}

/** Hann window, in place, to suppress edge leakage. */
function applyHannWindow(field: Float32Array, n: number) {
  const win = new Float32Array(n);
  for (let i = 0; i < n; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) field[y * n + x]! *= win[x]! * win[y]!;
}

const median = (values: number[]) => {
  if (!values.length) return 0;
  values.sort((a, b) => a - b);
  return values[values.length >> 1]!;
};

/** Median log-magnitude per integer radius from the centre (DC cross excluded). */
export function radialMedian(spec: Float32Array, n: number): number[] {
  const h = n / 2;
  const buckets: number[][] = Array.from({ length: Math.ceil(Math.SQRT2 * h) + 1 }, () => []);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (Math.abs(x - h) <= 1 || Math.abs(y - h) <= 1) continue;
      buckets[Math.round(Math.hypot(x - h, y - h))]!.push(spec[y * n + x]!);
    }
  }
  return buckets.map(median);
}

function isLocalMax(spec: Float32Array, n: number, x: number, y: number): boolean {
  const v = spec[y * n + x]!;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && spec[(y + dy) * n + x + dx]! > v) return false;
    }
  }
  return true;
}

/** Excess over the radial baseline of every local maximum off the axes, strongest first. */
export function peakExcesses(spec: Float32Array, n: number, baseline: readonly number[]): number[] {
  const h = n / 2;
  const minR = Math.max(4, n / 32);
  const excesses: number[] = [];
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      if (Math.abs(x - h) <= 2 || Math.abs(y - h) <= 2) continue; // axes carry edge / block artefacts
      const rad = Math.hypot(x - h, y - h);
      if (rad < minR || rad > h || !isLocalMax(spec, n, x, y)) continue;
      excesses.push(spec[y * n + x]! - baseline[Math.round(rad)]!);
    }
  }
  return excesses.sort((a, b) => b - a);
}

/** Number of strongest peaks averaged into the peak score. */
const TOP_PEAKS = 4;
/** Excess (log-magnitude) above which a peak counts as periodic. */
const PEAK_THRESHOLD = 2;

/**
 * Residual spectrum of the central N×N crop (N ≤ 512, power of two) taken at
 * native resolution, because resampling destroys the artefacts we look for.
 */
export function residualSpectrum(p: Pixels, maxN = 512): SpectrumResult {
  const n = spectrumSize(p.width, p.height, maxN);
  const r = residual(centralCrop(toGray(p), p.width, p.height, n), n, n);
  applyHannWindow(r, n);
  const spec = logSpectrum(r, n);
  const excesses = peakExcesses(spec, n, radialMedian(spec, n));
  const top = excesses.slice(0, TOP_PEAKS);
  const peakScore = top.length ? top.reduce((a, b) => a + b, 0) / top.length : 0;
  const peaks = excesses.filter((z) => z > PEAK_THRESHOLD).length;
  return { n, spectrum: spec, peakScore, peaks };
}

// ---------- Rendering helpers ----------

const INFERNO: [number, number, number][] = [
  [0, 0, 4],
  [40, 11, 84],
  [101, 21, 110],
  [159, 42, 99],
  [212, 72, 66],
  [245, 125, 21],
  [250, 193, 39],
  [252, 255, 164],
];

export function colormap(t: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, t)) * (INFERNO.length - 1);
  const i = Math.min(INFERNO.length - 2, Math.floor(x));
  const f = x - i;
  const a = INFERNO[i]!;
  const b = INFERNO[i + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

function percentile(values: Float32Array, q: number): number {
  const step = Math.max(1, Math.floor(values.length / 20000));
  const sample: number[] = [];
  for (let i = 0; i < values.length; i += step) sample.push(values[i]!);
  sample.sort((a, b) => a - b);
  return sample[Math.min(sample.length - 1, Math.floor(q * sample.length))] ?? 0;
}

/** Maps a scalar field to RGBA with percentile-based contrast stretching. */
export function renderField(
  v: Float32Array,
  w: number,
  h: number,
  lo = 0.01,
  hi = 0.995,
  gray = false
): Uint8ClampedArray {
  const a = percentile(v, lo);
  const b = percentile(v, hi);
  const span = b - a || 1;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const t = (v[i]! - a) / span;
    if (gray) {
      const c = Math.min(255, Math.max(0, t * 255));
      out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = c;
    } else {
      const [r, g, bl] = colormap(t);
      out[i * 4] = r;
      out[i * 4 + 1] = g;
      out[i * 4 + 2] = bl;
    }
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** |residual| map, for visualising where sensor-like noise is present or missing. */
export function noiseField(p: Pixels): Float32Array {
  const g = toGray(p);
  const r = residual(g, p.width, p.height);
  for (let i = 0; i < r.length; i++) r[i] = Math.abs(r[i]!);
  return r;
}

/** Per-pixel max channel difference between the original and a re-compressed copy. */
export function elaField(orig: Pixels, recompressed: Pixels): Float32Array {
  const n = orig.width * orig.height;
  const out = new Float32Array(n);
  const a = orig.data;
  const b = recompressed.data;
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    out[i] = Math.max(Math.abs(a[j]! - b[j]!), Math.abs(a[j + 1]! - b[j + 1]!), Math.abs(a[j + 2]! - b[j + 2]!));
  }
  return out;
}
