import { describe, expect, test } from 'bun:test';
import { RawImage } from '@huggingface/transformers';
import { MODELS } from '@/lib/detect/model-info';
import {
  aiProbability,
  type ImageSource,
  preprocessCommunityForensics,
  progressAggregator,
  sigmoid,
} from '@/lib/detect/models';

describe('model registry', () => {
  test('ids are unique and every model declares its preprocessing and licence', () => {
    expect(new Set(MODELS.map((m) => m.id)).size).toBe(MODELS.length);
    for (const m of MODELS) {
      expect(['community-forensics', 'processor']).toContain(m.preprocess);
      expect(m.license).toBeTruthy();
      expect(m.sizeMB).toBeGreaterThan(0);
    }
  });
});

describe('progressAggregator', () => {
  test('sums per-file progress and ignores other events', () => {
    const calls: [string, number, number][] = [];
    const onEvent = progressAggregator('m', (...args) => calls.push(args));
    onEvent({ status: 'initiate', file: 'a' });
    onEvent({ status: 'progress', file: 'a', loaded: 10, total: 100 });
    onEvent({ status: 'progress', file: 'b', loaded: 5, total: 50 });
    onEvent({ status: 'progress', file: 'a', loaded: 100, total: 100 });
    onEvent({ status: 'progress', file: 'c' }); // no total
    expect(calls).toEqual([
      ['m', 10, 100],
      ['m', 15, 150],
      ['m', 105, 150],
    ]);
  });

  test('works without a callback', () => {
    expect(() => progressAggregator('m')({ status: 'progress', file: 'a', loaded: 1, total: 2 })).not.toThrow();
  });
});

describe('scores', () => {
  test('sigmoid', () => {
    expect(sigmoid(0)).toBe(0.5);
    expect(sigmoid(10)).toBeGreaterThan(0.9999);
    expect(sigmoid(-10)).toBeLessThan(0.0001);
  });

  test('aiProbability picks the AI label whatever its index', () => {
    expect(aiProbability([2, 0], { 0: 'artificial', 1: 'human' })).toBeCloseTo(sigmoid(2));
    expect(aiProbability([0, 2], { 0: 'real', 1: 'FAKE' })).toBeCloseTo(sigmoid(2));
    expect(aiProbability([0, 0], { 0: 'human', 1: 'AI' })).toBeCloseTo(0.5);
  });

  test('aiProbability is numerically stable for large logits', () => {
    expect(aiProbability([1000, 0], { 0: 'artificial', 1: 'human' })).toBeCloseTo(1);
  });
});

describe('Community Forensics preprocessing', () => {
  /** A source that records the requested size and returns a solid colour. */
  function solidSource(width: number, height: number, rgb: [number, number, number]) {
    const requests: [number, number][] = [];
    const source: ImageSource = {
      width,
      height,
      async resize(w, h) {
        requests.push([w, h]);
        const data = new Uint8ClampedArray(w * h * 3);
        for (let i = 0; i < w * h; i++) data.set(rgb, i * 3);
        return new RawImage(data, w, h, 3);
      },
    };
    return { source, requests };
  }

  test('scales the short edge to 440 and centre-crops 384×384', async () => {
    const { source, requests } = solidSource(1000, 500, [128, 128, 128]);
    const tensor = await preprocessCommunityForensics(source);
    expect(requests).toEqual([[880, 440]]);
    expect(tensor.dims).toEqual([1, 3, 384, 384]);
  });

  test('never resizes below the crop size', async () => {
    const { source, requests } = solidSource(100, 10, [0, 0, 0]);
    await preprocessCommunityForensics(source);
    expect(requests[0]![1]).toBeGreaterThanOrEqual(384);
  });

  test('applies CLIP normalisation per channel', async () => {
    const { source } = solidSource(384, 384, [255, 0, 255]);
    const data = (await preprocessCommunityForensics(source)).data as Float32Array;
    const plane = 384 * 384;
    expect(data[0]).toBeCloseTo((1 - 0.48145466) / 0.26862954, 4);
    expect(data[plane]).toBeCloseTo((0 - 0.4578275) / 0.26130258, 4);
    expect(data[2 * plane + plane - 1]).toBeCloseTo((1 - 0.40821073) / 0.27577711, 4);
  });
});
