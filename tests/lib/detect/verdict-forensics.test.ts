import { describe, expect, test } from 'bun:test';
import { fft, residualSpectrum } from '@/lib/detect/forensics';
import type { MetadataReport, ModelResult, Signal } from '@/lib/detect/types';
import { computeVerdict, ensembleScore } from '@/lib/detect/verdict';

const models = (a: number, b: number): ModelResult[] => [
  { id: 'community-forensics', pAI: a, ms: 1 },
  { id: 'smogy', pAI: b, ms: 1 },
];

const meta = (signals: Signal[]): MetadataReport => ({ format: 'jpeg', hasC2paPayload: false, signals, fields: [] });

describe('verdict', () => {
  test('ensemble leans on the most confident detector', () => {
    expect(ensembleScore(models(0.0, 1.0))).toBeCloseTo(0.75);
    expect(ensembleScore(models(0.01, 0.02))).toBeLessThan(0.05);
    expect(ensembleScore([])).toBeUndefined();
  });

  test('declared AI metadata overrides the detectors', () => {
    const v = computeVerdict({
      metadata: meta([{ id: 'gen-params', title: 'params', direction: 'ai', strength: 'conclusive', source: 'png' }]),
      models: models(0.01, 0.01),
    });
    expect(v.kind).toBe('ai-declared');
    expect(v.score).toBeGreaterThanOrEqual(0.97);
  });

  test('AI editing declaration', () => {
    const v = computeVerdict({
      metadata: meta([{ id: 'x', title: 'composite', direction: 'ai-edit', strength: 'strong', source: 'xmp' }]),
      models: models(0.1, 0.1),
    });
    expect(v.kind).toBe('ai-edited');
  });

  test('bands from detector scores', () => {
    expect(computeVerdict({ models: models(0.99, 0.99) }).kind).toBe('likely-ai');
    expect(computeVerdict({ models: models(0.02, 0.92) }).kind).toBe('possibly-ai');
    expect(computeVerdict({ models: models(0.3, 0.4) }).kind).toBe('uncertain');
    expect(computeVerdict({ models: models(0.01, 0.0) }).kind).toBe('likely-real');
  });

  test('camera EXIF slightly lowers the score', () => {
    const cam: Signal = { id: 'camera', title: 'Camera: X', direction: 'real', strength: 'moderate', source: 'exif' };
    const plain = computeVerdict({ models: models(0.6, 0.6) });
    const withCam = computeVerdict({ metadata: meta([cam]), models: models(0.6, 0.6) });
    expect(withCam.score).toBeLessThan(plain.score);
  });

  test('signed capture with low detector scores is a verified capture', () => {
    const v = computeVerdict({
      c2pa: {
        present: true,
        manifestCount: 1,
        validationErrors: [],
        actions: [],
        ingredients: [],
        signals: [{ id: 'c2pa-capture', title: 'capture', direction: 'real', strength: 'strong', source: 'c2pa' }],
      },
      models: models(0.05, 0.01),
    });
    expect(v.kind).toBe('verified-capture');
  });
});

describe('forensics', () => {
  test('FFT finds the frequency of a cosine', () => {
    const n = 64;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = Math.cos((2 * Math.PI * 5 * i) / n);
    fft(re, im);
    const mags = Array.from(re, (r, i) => Math.hypot(r, im[i]!));
    const peak = mags.indexOf(Math.max(...mags.slice(0, n / 2)));
    expect(peak).toBe(5);
    expect(mags[5]).toBeCloseTo(n / 2, 5);
  });

  function noiseImage(n: number, periodic: boolean) {
    // mulberry32: a small PRNG without the periodic structure of a naive LCG.
    let s = 42;
    const rand = () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const data = new Uint8ClampedArray(n * n * 4);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        // Up-sampling-like periodic artefact with period 4 in both directions.
        const v =
          128 + (rand() - 0.5) * 40 + (periodic ? 12 * Math.cos((Math.PI * x) / 2) * Math.cos((Math.PI * y) / 2) : 0);
        const i = (y * n + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = v;
        data[i + 3] = 255;
      }
    }
    return { data, width: n, height: n };
  }

  test('periodic up-sampling artefacts raise the spectral peak score', () => {
    const clean = residualSpectrum(noiseImage(256, false));
    const periodic = residualSpectrum(noiseImage(256, true));
    expect(clean.n).toBe(256);
    expect(periodic.peakScore).toBeGreaterThan(clean.peakScore + 1);
    expect(clean.peaks).toBe(0);
    expect(periodic.peaks).toBe(4); // (±N/4, ±N/4)
  });
});
