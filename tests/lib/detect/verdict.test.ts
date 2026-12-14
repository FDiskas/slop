import { describe, expect, test } from 'bun:test';
import type { C2paReport, MetadataReport, ModelResult, Signal } from '@/lib/detect/types';
import {
  allSignals,
  bandFor,
  computeVerdict,
  detectorsDisagree,
  ensembleScore,
  THRESHOLDS,
} from '@/lib/detect/verdict';

const models = (...scores: number[]): ModelResult[] => scores.map((pAI, i) => ({ id: `m${i}`, pAI, ms: 1 }));

const signal = (overrides: Partial<Signal>): Signal => ({
  id: 'x',
  title: 'X',
  direction: 'ai',
  strength: 'conclusive',
  source: 'xmp',
  ...overrides,
});

const metadata = (...signals: Signal[]): MetadataReport => ({
  format: 'png',
  signals,
  fields: [],
  hasC2paPayload: false,
});

const c2pa = (...signals: Signal[]): C2paReport => ({
  present: true,
  manifestCount: 1,
  validationErrors: [],
  actions: [],
  ingredients: [],
  signals,
});

const declaredAi = signal({ id: 'gen-params' });
const declaredEdit = signal({ id: 'composite', direction: 'ai-edit', strength: 'strong' });
const signedCapture = signal({
  id: 'cap',
  title: 'Signed capture',
  source: 'c2pa',
  direction: 'real',
  strength: 'strong',
});
const cameraExif = signal({
  id: 'camera',
  title: 'Camera: X',
  direction: 'real',
  strength: 'moderate',
  source: 'exif',
});

describe('ensembleScore', () => {
  test('is undefined without results', () => {
    expect(ensembleScore([])).toBeUndefined();
  });

  test('is the score itself for one detector', () => {
    expect(ensembleScore(models(0.3))).toBeCloseTo(0.3);
  });

  test('leans on the most confident detector (half mean, half max)', () => {
    expect(ensembleScore(models(0, 1))).toBeCloseTo(0.75);
  });

  test('stays near zero when both detectors are', () => {
    expect(ensembleScore(models(0.01, 0.02))).toBeLessThan(0.05);
  });
});

describe('detectorsDisagree', () => {
  test.each([
    [[], false],
    [[0.9], false],
    [[0.9, 0.5], false],
    [[0.6, 0], false],
    [[0.95, 0.1], true],
  ])('%j → %p', (scores, expected) => {
    expect(detectorsDisagree(models(...scores))).toBe(expected);
  });
});

describe('bandFor', () => {
  test.each([
    [1, 'likely-ai'],
    [THRESHOLDS.likelyAi, 'likely-ai'],
    [THRESHOLDS.likelyAi - 0.01, 'possibly-ai'],
    [THRESHOLDS.possiblyAi, 'possibly-ai'],
    [THRESHOLDS.uncertain, 'uncertain'],
    [THRESHOLDS.uncertain - 0.01, 'likely-real'],
    [0, 'likely-real'],
  ])('%d → %s', (score, kind) => {
    expect(bandFor(score)).toBe(kind as ReturnType<typeof bandFor>);
  });
});

describe('allSignals', () => {
  test('lists C2PA signals before metadata signals', () => {
    const signals = allSignals({ metadata: metadata(signal({ id: 'meta' })), c2pa: c2pa(signal({ id: 'c2pa' })) });
    expect(signals.map((s) => s.id)).toEqual(['c2pa', 'meta']);
  });
});

describe('declared provenance', () => {
  test('declared AI generation overrides low detector scores', () => {
    expect(computeVerdict({ metadata: metadata(declaredAi), models: models(0.01, 0.01) }).kind).toBe('ai-declared');
  });

  test('declared AI generation scores at least 97%', () => {
    expect(computeVerdict({ metadata: metadata(declaredAi), models: models(0.01) }).score).toBeGreaterThanOrEqual(0.97);
  });

  test('declared AI generation keeps a higher detector score', () => {
    expect(computeVerdict({ metadata: metadata(declaredAi), models: models(0.99) }).score).toBeCloseTo(0.99);
  });

  test('lists at most three declarations, then the detectors', () => {
    const signals = [1, 2, 3, 4].map((i) => signal({ id: `s${i}`, title: `S${i}` }));
    expect(computeVerdict({ metadata: metadata(...signals), models: models(0.99) }).reasons).toEqual([
      'S1',
      'S2',
      'S3',
      'Neural detectors: 99% AI likelihood.',
    ]);
  });

  test('declared AI editing gives an AI-edited verdict', () => {
    expect(computeVerdict({ metadata: metadata(declaredEdit), models: models(0.1, 0.1) }).kind).toBe('ai-edited');
  });

  test('moderate AI hints alone do not declare AI', () => {
    const hint = signal({ strength: 'moderate' });
    expect(computeVerdict({ metadata: metadata(hint), models: models(0.1) }).kind).toBe('likely-real');
  });

  test('declared AI wins over a signed capture', () => {
    const verdict = computeVerdict({ metadata: metadata(declaredAi), c2pa: c2pa(signedCapture), models: models(0.05) });
    expect(verdict.kind).toBe('ai-declared');
  });
});

describe('signed camera captures', () => {
  test('a signed capture with low detector scores is verified', () => {
    expect(computeVerdict({ c2pa: c2pa(signedCapture), models: models(0.05, 0.01) }).kind).toBe('verified-capture');
  });

  test('a signed capture is verified even without detector scores', () => {
    expect(computeVerdict({ c2pa: c2pa(signedCapture), models: [] }).kind).toBe('verified-capture');
  });

  test('detectors confident of AI override a signed capture', () => {
    expect(computeVerdict({ c2pa: c2pa(signedCapture), models: models(0.95) }).kind).toBe('likely-ai');
  });

  test('a weak (invalid) capture claim is not verified', () => {
    const invalid = signal({ ...signedCapture, strength: 'weak' });
    expect(computeVerdict({ c2pa: c2pa(invalid), models: models(0.1) }).kind).toBe('likely-real');
  });
});

describe('detector verdicts', () => {
  test.each([
    [[0.99, 0.99], 'likely-ai'],
    [[0.02, 0.92], 'possibly-ai'],
    [[0.3, 0.4], 'uncertain'],
    [[0.01, 0], 'likely-real'],
  ])('%j → %s', (scores, kind) => {
    expect(computeVerdict({ models: models(...scores) }).kind).toBe(kind as ReturnType<typeof bandFor>);
  });

  test('camera EXIF slightly lowers the score', () => {
    const plain = computeVerdict({ models: models(0.6, 0.6) });
    const withCamera = computeVerdict({ metadata: metadata(cameraExif), models: models(0.6, 0.6) });
    expect(withCamera.score).toBeLessThan(plain.score);
  });

  test('camera EXIF is listed as a reason', () => {
    const verdict = computeVerdict({ metadata: metadata(cameraExif), models: models(0.6) });
    expect(verdict.reasons[1]).toContain('Camera: X');
  });

  test('disagreeing detectors in the "possibly" band get a cautionary summary', () => {
    expect(computeVerdict({ models: models(0.97, 0.2) }).summary).toContain('One detector');
  });

  test('disagreement is mentioned in the detector reason', () => {
    expect(computeVerdict({ models: models(0.97, 0.2) }).reasons[0]).toContain('detectors disagree');
  });
});

describe('no evidence', () => {
  const verdict = computeVerdict({ models: [] });

  test('is inconclusive', () => {
    expect(verdict.kind).toBe('uncertain');
  });

  test('says there is not enough evidence', () => {
    expect(verdict.title).toBe('Not enough evidence');
  });

  test('sits at 50% with no detector score', () => {
    expect([verdict.score, verdict.modelScore]).toEqual([0.5, undefined]);
  });
});
