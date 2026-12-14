import { describe, expect, test } from 'bun:test';
import {
  colormap,
  elaField,
  noiseField,
  type Pixels,
  peakExcesses,
  radialMedian,
  renderField,
  spectrumSize,
  toGray,
} from '@/lib/detect/forensics';

function solid(width: number, height: number, rgb: [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([...rgb, 255], i * 4);
  return { width, height, data };
}

describe('spectrum helpers', () => {
  test.each([
    [1000, 800, 512, 512],
    [300, 200, 512, 128],
    [64, 64, 32, 32],
    [1, 1, 512, 2],
  ])('spectrumSize(%d, %d, max %d) → %d', (w, h, max, n) => {
    expect(spectrumSize(w, h, max)).toBe(n);
  });

  test('a flat spectrum has a flat radial median and no peaks', () => {
    const n = 32;
    const spec = new Float32Array(n * n).fill(1);
    const baseline = radialMedian(spec, n);
    expect(baseline.filter((v) => v !== 0).every((v) => v === 1)).toBe(true);
    expect(peakExcesses(spec, n, baseline).every((z) => z === 0)).toBe(true);
  });

  test('an isolated bright point off the axes is the strongest peak', () => {
    const n = 64;
    const spec = new Float32Array(n * n).fill(1);
    spec[(32 + 12) * n + 32 + 9] = 9;
    const excesses = peakExcesses(spec, n, radialMedian(spec, n));
    expect(excesses[0]).toBe(8);
  });
});

describe('visual forensics', () => {
  test('gray conversion uses luma weights', () => {
    expect(toGray(solid(1, 1, [255, 255, 255]))[0]).toBeCloseTo(255, 0);
    expect(toGray(solid(1, 1, [0, 255, 0]))[0]!).toBeGreaterThan(toGray(solid(1, 1, [255, 0, 0]))[0]!);
  });

  test('a flat image has no noise', () => {
    expect(noiseField(solid(8, 8, [100, 100, 100])).every((v) => v === 0)).toBe(true);
  });

  test('ELA is the largest per-channel difference', () => {
    const a = solid(2, 1, [10, 20, 30]);
    const b = solid(2, 1, [12, 15, 31]);
    expect([...elaField(a, b)]).toEqual([5, 5]);
  });

  test('colormap runs from dark to light and clamps', () => {
    expect(colormap(0)).toEqual([0, 0, 4]);
    expect(colormap(1)).toEqual([252, 255, 164]);
    expect(colormap(-5)).toEqual(colormap(0));
    expect(colormap(5)).toEqual(colormap(1));
  });

  test('renderField maps values to opaque RGBA, in colour or gray', () => {
    const field = new Float32Array([0, 1, 2, 3]);
    const color = renderField(field, 2, 2);
    expect(color).toHaveLength(16);
    expect([color[3], color[7], color[11], color[15]]).toEqual([255, 255, 255, 255]);
    const gray = renderField(field, 2, 2, 0, 1, true);
    expect(gray[0]).toBe(0);
    expect(gray[12]).toBe(255);
    expect(gray[12]).toBe(gray[13]!);
  });

  test('renderField copes with a constant field', () => {
    expect(() => renderField(new Float32Array(4).fill(7), 2, 2)).not.toThrow();
  });
});
