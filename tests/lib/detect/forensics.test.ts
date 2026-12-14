import { describe, expect, test } from 'bun:test';
import {
  colormap,
  elaField,
  type Field,
  fftInPlace,
  noiseField,
  type Pixels,
  peakExcesses,
  radialMedian,
  renderGrayscale,
  renderHeatmap,
  residual,
  residualSpectrum,
  spectrumSize,
  toGray,
} from '@/lib/detect/forensics';

const FULL_RANGE = { low: 0, high: 1 };

function solid(width: number, height: number, rgb: [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([...rgb, 255], i * 4);
  return { width, height, data };
}

const field = (values: number[], width: number): Field => ({
  values: Float32Array.from(values),
  width,
  height: values.length / width,
});

const flatSpectrum = (size: number): Field => field(new Array(size * size).fill(1), size);

/** Gray noise, optionally with a period-4 grid like decoder up-sampling leaves. */
function noiseImage(size: number, { periodic }: { periodic: boolean }): Pixels {
  // mulberry32: a small PRNG without the periodic structure of a naive LCG.
  let seed = 42;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grid = periodic ? 12 * Math.cos((Math.PI * x) / 2) * Math.cos((Math.PI * y) / 2) : 0;
      const level = 128 + (random() - 0.5) * 40 + grid;
      data.set([level, level, level, 255], (y * size + x) * 4);
    }
  }
  return { data, width: size, height: size };
}

describe('FFT', () => {
  const n = 64;
  const cosine = () => {
    const real = Float64Array.from({ length: n }, (_, i) => Math.cos((2 * Math.PI * 5 * i) / n));
    const imag = new Float64Array(n);
    fftInPlace(real, imag);
    return Array.from(real, (value, i) => Math.hypot(value, imag[i]!));
  };

  test('puts a cosine at its frequency bin', () => {
    const magnitudes = cosine();
    expect(magnitudes.indexOf(Math.max(...magnitudes.slice(0, n / 2)))).toBe(5);
  });

  test('a unit cosine has magnitude N/2 at its frequency', () => {
    expect(cosine()[5]).toBeCloseTo(n / 2, 5);
  });
});

describe('spectrumSize', () => {
  test.each([
    [1000, 800, 512, 512],
    [300, 200, 512, 128],
    [64, 64, 32, 32],
    [1, 1, 512, 2],
  ])('(%d × %d, max %d) → %d', (width, height, max, size) => {
    expect(spectrumSize(width, height, max)).toBe(size);
  });
});

describe('peak detection', () => {
  test('a flat spectrum has a flat radial baseline', () => {
    const baseline = radialMedian(flatSpectrum(32));
    expect(baseline.filter((value) => value !== 0).every((value) => value === 1)).toBe(true);
  });

  test('a flat spectrum has no peaks above its baseline', () => {
    const spectrum = flatSpectrum(32);
    expect(peakExcesses(spectrum, radialMedian(spectrum)).every((excess) => excess === 0)).toBe(true);
  });

  test('an isolated bright point off the axes is the strongest peak', () => {
    const spectrum = flatSpectrum(64);
    spectrum.values[(32 + 12) * 64 + 32 + 9] = 9;
    expect(peakExcesses(spectrum, radialMedian(spectrum))[0]).toBe(8);
  });

  test('points on the axes are ignored (edge and JPEG block energy)', () => {
    const spectrum = flatSpectrum(64);
    spectrum.values[32 * 64 + 50] = 9;
    expect(peakExcesses(spectrum, radialMedian(spectrum))[0]).toBe(0);
  });
});

describe('residualSpectrum', () => {
  const clean = residualSpectrum(noiseImage(256, { periodic: false }));
  const periodic = residualSpectrum(noiseImage(256, { periodic: true }));

  test('analyses the largest power-of-two crop', () => {
    expect(clean.spectrum.width).toBe(256);
  });

  test('random noise has no periodic peaks', () => {
    expect(clean.peaks).toBe(0);
  });

  test('an up-sampling grid shows as four peaks at (±N/4, ±N/4)', () => {
    expect(periodic.peaks).toBe(4);
  });

  test('an up-sampling grid raises the peak score', () => {
    expect(periodic.peakScore).toBeGreaterThan(clean.peakScore + 1);
  });
});

describe('pixel transforms', () => {
  test('white has full luma', () => {
    expect(toGray(solid(1, 1, [255, 255, 255])).values[0]).toBeCloseTo(255, 0);
  });

  test('green weighs more than red in luma', () => {
    expect(toGray(solid(1, 1, [0, 255, 0])).values[0]!).toBeGreaterThan(toGray(solid(1, 1, [255, 0, 0])).values[0]!);
  });

  test('the residual of a single bright pixel is its excess over the neighbours', () => {
    const image = field([0, 0, 0, 0, 8, 0, 0, 0, 0], 3);
    expect(residual(image).values[4]).toBe(8);
  });

  test('the residual leaves the border at zero', () => {
    const image = field([5, 5, 5, 5, 5, 5, 5, 5, 5], 3);
    expect([...residual(image).values].filter((_, i) => i !== 4)).toEqual(new Array(8).fill(0));
  });

  test('a flat image has no noise', () => {
    expect(noiseField(solid(8, 8, [100, 100, 100])).values.every((value) => value === 0)).toBe(true);
  });

  test('ELA is the largest per-channel difference', () => {
    expect([...elaField(solid(2, 1, [10, 20, 30]), solid(2, 1, [12, 15, 31])).values]).toEqual([5, 5]);
  });
});

describe('rendering', () => {
  test.each([
    [0, [0, 0, 4]],
    [1, [252, 255, 164]],
    [-5, [0, 0, 4]],
    [5, [252, 255, 164]],
  ])('colormap(%d) → %j', (t, rgb) => {
    expect(colormap(t)).toEqual(rgb as [number, number, number]);
  });

  test('heat maps are opaque RGBA', () => {
    const rgba = renderHeatmap(field([0, 1, 2, 3], 2), FULL_RANGE);
    expect([rgba[3], rgba[7], rgba[11], rgba[15]]).toEqual([255, 255, 255, 255]);
  });

  test('grayscale maps the lowest value to black', () => {
    expect(renderGrayscale(field([0, 1, 2, 3], 2), FULL_RANGE)[0]).toBe(0);
  });

  test('grayscale maps the highest value to white', () => {
    expect([...renderGrayscale(field([0, 1, 2, 3], 2), FULL_RANGE).slice(12, 15)]).toEqual([255, 255, 255]);
  });

  test('a constant field renders without dividing by zero', () => {
    expect(renderHeatmap(field([7, 7, 7, 7], 2), FULL_RANGE).every(Number.isFinite)).toBe(true);
  });
});
