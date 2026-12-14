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
const [first, second] = MODELS.map((model) => model.id) as [string, string];
const metadata: MetadataReport = {
  format: 'jpeg',
  fields: [],
  hasC2paPayload: false,
  signals: [{ id: 'gen-params', title: 'Generated', direction: 'ai', strength: 'conclusive', source: 'png' }],
};

const run = (...actions: AnalysisAction[]) =>
  actions.reduce<AnalysisState | null>(analysisReducer, null) as AnalysisState;
const start: AnalysisAction = { type: 'start', runId: 1, file, previewUrl: 'blob:1' };

const worker = (message: Extract<AnalysisAction, { type: 'worker' }>['message']): AnalysisAction => ({
  type: 'worker',
  runId: 1,
  message,
});
const provenanceDone: AnalysisAction[] = [
  { type: 'metadata', runId: 1, metadata },
  { type: 'c2pa', runId: 1, report: { ...EMPTY_C2PA } },
];
const workerDone = worker({ type: 'done', id: 1 });
const firstResult = worker({ type: 'model', id: 1, modelId: first, pAI: 0.9, ms: 12 });
const secondError = worker({ type: 'model-error', id: 1, modelId: second, message: 'OOM' });

describe('analysisReducer', () => {
  test('start stores the file and preview', () => {
    expect(run(start)).toMatchObject({ runId: 1, file, previewUrl: 'blob:1', models: {}, workerDone: false });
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

  test('stores a model result and a model error per model', () => {
    const state = run(start, firstResult, secondError);
    expect(state.models).toEqual({ [first]: { pAI: 0.9, ms: 12 }, [second]: { error: 'OOM' } });
  });

  test('stores a forensics error', () => {
    const state = run(start, worker({ type: 'forensics-error', id: 1, message: 'decode failed' }));
    expect(state.forensicsError).toBe('decode failed');
  });

  test('progress messages do not change model results', () => {
    const state = run(start, worker({ type: 'progress', modelId: first, loaded: 1, total: 1 }));
    expect(state.models).toEqual({});
  });

  test('reset clears everything', () => {
    expect(analysisReducer(run(start), { type: 'reset' })).toBeNull();
  });
});

describe('selectStage', () => {
  test('starts with provenance', () => {
    expect(selectStage(run(start))).toBe('Reading metadata and Content Credentials…');
  });

  test('moves to the detectors once provenance is done', () => {
    expect(selectStage(run(start, ...provenanceDone))).toBe('Running neural detectors…');
  });

  test('is empty when the worker is done', () => {
    expect(selectStage(run(start, ...provenanceDone, workerDone))).toBeUndefined();
  });
});

describe('isPending', () => {
  test('a new run is pending', () => {
    expect(isPending(run(start))).toBe(true);
  });

  test('a run is still pending after provenance alone', () => {
    expect(isPending(run(start, ...provenanceDone))).toBe(true);
  });

  test('a run is no longer pending when provenance and the worker are done', () => {
    expect(isPending(run(start, ...provenanceDone, workerDone))).toBe(false);
  });
});

describe('isProvenanceDone', () => {
  test('needs metadata and C2PA', () => {
    expect(isProvenanceDone(run(start, provenanceDone[0]!))).toBe(false);
  });

  test('is true after metadata and C2PA', () => {
    expect(isProvenanceDone(run(start, ...provenanceDone))).toBe(true);
  });
});

describe('selectActiveModel', () => {
  test('is the first model without a result', () => {
    expect(selectActiveModel(run(start))).toBe(first);
  });

  test('skips a model that failed', () => {
    expect(selectActiveModel(run(start, worker({ type: 'model-error', id: 1, modelId: first, message: 'x' })))).toBe(
      second
    );
  });

  test('is empty when the worker is done', () => {
    expect(selectActiveModel(run(start, workerDone))).toBeUndefined();
  });
});

describe('selectModelResults', () => {
  test('lists only models with a score', () => {
    expect(selectModelResults(run(start, firstResult, secondError))).toEqual([{ id: first, pAI: 0.9, ms: 12 }]);
  });
});

describe('selectVerdict and selectSignals', () => {
  test('the verdict uses metadata', () => {
    expect(selectVerdict(run(start, { type: 'metadata', runId: 1, metadata })).kind).toBe('ai-declared');
  });

  test('signals come from metadata', () => {
    const state = run(start, { type: 'metadata', runId: 1, metadata });
    expect(selectSignals(state).map((signal) => signal.id)).toEqual(['gen-params']);
  });
});
