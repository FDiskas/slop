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

const models = (...ps: number[]): ModelResult[] => ps.map((pAI, i) => ({ id: `m${i}`, pAI, ms: 1 }));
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

describe('ensemble', () => {
  test('is undefined without results and the value itself for one', () => {
    expect(ensembleScore([])).toBeUndefined();
    expect(ensembleScore(models(0.3))).toBeCloseTo(0.3);
  });

  test('detectors disagree only when far apart', () => {
    expect(detectorsDisagree(models(0.9))).toBe(false);
    expect(detectorsDisagree(models(0.9, 0.5))).toBe(false);
    expect(detectorsDisagree(models(0.95, 0.1))).toBe(true);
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

describe('computeVerdict', () => {
  test('C2PA signals come before metadata signals', () => {
    const a = signal({ id: 'a', source: 'c2pa' });
    const b = signal({ id: 'b' });
    expect(allSignals({ metadata: metadata(b), c2pa: c2pa(a) }).map((s) => s.id)).toEqual(['a', 'b']);
  });

  test('moderate AI hints alone do not declare AI', () => {
    const v = computeVerdict({ metadata: metadata(signal({ strength: 'moderate' })), models: models(0.1) });
    expect(v.kind).toBe('likely-real');
  });

  test('declared AI keeps a high detector score and lists at most three reasons plus the detectors', () => {
    const signals = [1, 2, 3, 4].map((i) => signal({ id: `s${i}`, title: `S${i}` }));
    const v = computeVerdict({ metadata: metadata(...signals), models: models(0.99) });
    expect(v.kind).toBe('ai-declared');
    expect(v.score).toBeCloseTo(0.99);
    expect(v.reasons).toEqual(['S1', 'S2', 'S3', 'Neural detectors: 99% AI likelihood.']);
  });

  test('declared AI wins over a signed capture', () => {
    const capture = signal({ id: 'cap', source: 'c2pa', direction: 'real', strength: 'strong' });
    const v = computeVerdict({ metadata: metadata(signal({})), c2pa: c2pa(capture), models: models(0.05) });
    expect(v.kind).toBe('ai-declared');
  });

  test('detectors confident of AI override a signed capture', () => {
    const capture = signal({ id: 'cap', source: 'c2pa', direction: 'real', strength: 'strong' });
    expect(computeVerdict({ c2pa: c2pa(capture), models: models(0.95) }).kind).toBe('likely-ai');
    expect(computeVerdict({ c2pa: c2pa(capture), models: [] }).kind).toBe('verified-capture');
  });

  test('a weak (invalid) capture claim is not a verified capture', () => {
    const capture = signal({ id: 'cap', source: 'c2pa', direction: 'real', strength: 'weak' });
    expect(computeVerdict({ c2pa: c2pa(capture), models: models(0.1) }).kind).toBe('likely-real');
  });

  test('no evidence at all is inconclusive', () => {
    const v = computeVerdict({ models: [] });
    expect(v).toMatchObject({ kind: 'uncertain', title: 'Not enough evidence', score: 0.5, reasons: [] });
    expect(v.modelScore).toBeUndefined();
  });

  test('disagreeing detectors in the "possibly" band get a cautionary summary', () => {
    const v = computeVerdict({ models: models(0.97, 0.2) });
    expect(v.kind).toBe('possibly-ai');
    expect(v.summary).toContain('One detector');
    expect(v.reasons[0]).toContain('detectors disagree');
  });
});
