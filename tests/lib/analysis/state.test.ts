import { describe, expect, test } from 'bun:test';
import {
  type AnalysisAction,
  type AnalysisState,
  analysisReducer,
  isPending,
  isProvenanceDone,
  selectActiveModel,
  selectModelResults,
  selectSignals,
  selectStage,
  selectVerdict,
} from '@/lib/analysis/state';
import { EMPTY_C2PA } from '@/lib/detect/c2pa-summary';
import { MODELS } from '@/lib/detect/model-info';
import type { MetadataReport } from '@/lib/detect/types';

const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
const [first, second] = MODELS.map((m) => m.id) as [string, string];
const metadata: MetadataReport = {
  format: 'jpeg',
  fields: [],
  hasC2paPayload: false,
  signals: [{ id: 'gen-params', title: 'Generated', direction: 'ai', strength: 'conclusive', source: 'png' }],
};

const run = (...actions: AnalysisAction[]) =>
  actions.reduce<AnalysisState | null>(analysisReducer, null) as AnalysisState;
const start: AnalysisAction = { type: 'start', runId: 1, file, previewUrl: 'blob:1' };

describe('analysisReducer', () => {
  test('start creates a fresh pending state', () => {
    const state = run(start);
    expect(state).toMatchObject({ runId: 1, file, previewUrl: 'blob:1', models: {}, workerDone: false });
    expect(isPending(state)).toBe(true);
    expect(selectStage(state)).toBe('Reading metadata and Content Credentials…');
  });

  test('ignores actions from an earlier run', () => {
    const state = run(start, { ...start, runId: 2 }, { type: 'metadata', runId: 1, metadata });
    expect(state.metadataDone).toBe(false);
  });

  test('ignores run actions before any start', () => {
    expect(analysisReducer(null, { type: 'metadata', runId: 1, metadata })).toBeNull();
  });

  test('a failed metadata read still completes that stage', () => {
    expect(run(start, { type: 'metadata', runId: 1 })).toMatchObject({ metadata: undefined, metadataDone: true });
  });

  test('applies worker results and errors per model', () => {
    const state = run(
      start,
      { type: 'worker', runId: 1, message: { type: 'model', id: 1, modelId: first, pAI: 0.9, ms: 12 } },
      { type: 'worker', runId: 1, message: { type: 'model-error', id: 1, modelId: second, message: 'OOM' } },
      { type: 'worker', runId: 1, message: { type: 'forensics-error', id: 1, message: 'decode failed' } },
      { type: 'worker', runId: 1, message: { type: 'progress', modelId: first, loaded: 1, total: 1 } }
    );
    expect(state.models).toEqual({ [first]: { pAI: 0.9, ms: 12 }, [second]: { error: 'OOM' } });
    expect(state.forensicsError).toBe('decode failed');
    expect(selectModelResults(state)).toEqual([{ id: first, pAI: 0.9, ms: 12 }]);
  });

  test('reset clears everything', () => {
    expect(analysisReducer(run(start), { type: 'reset' })).toBeNull();
  });
});

describe('selectors', () => {
  test('stage and pending follow provenance, then the worker', () => {
    const provenance = run(
      start,
      { type: 'metadata', runId: 1, metadata },
      { type: 'c2pa', runId: 1, report: { ...EMPTY_C2PA } }
    );
    expect(isProvenanceDone(provenance)).toBe(true);
    expect(selectStage(provenance)).toBe('Running neural detectors…');
    const done = analysisReducer(provenance, { type: 'worker', runId: 1, message: { type: 'done', id: 1 } })!;
    expect(isPending(done)).toBe(false);
    expect(selectStage(done)).toBeUndefined();
  });

  test('the active model is the first without a result or error', () => {
    const state = run(start);
    expect(selectActiveModel(state)).toBe(first);
    const next = analysisReducer(state, {
      type: 'worker',
      runId: 1,
      message: { type: 'model-error', id: 1, modelId: first, message: 'x' },
    })!;
    expect(selectActiveModel(next)).toBe(second);
    const done = analysisReducer(next, { type: 'worker', runId: 1, message: { type: 'done', id: 1 } })!;
    expect(selectActiveModel(done)).toBeUndefined();
  });

  test('verdict and signals use metadata and C2PA', () => {
    const state = run(start, { type: 'metadata', runId: 1, metadata });
    expect(selectVerdict(state).kind).toBe('ai-declared');
    expect(selectSignals(state).map((s) => s.id)).toEqual(['gen-params']);
  });
});
