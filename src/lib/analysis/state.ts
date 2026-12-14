import { MODELS } from '../detect/model-info';
import type { WorkerResponse } from '../detect/protocol';
import type { C2paReport, ForensicsReport, MetadataReport, ModelResult, Signal, Verdict } from '../detect/types';
import { allSignals, computeVerdict } from '../detect/verdict';

export interface ModelState {
  pAI?: number;
  ms?: number;
  error?: string;
}

export interface AnalysisState {
  /** Identifies the run; actions from older runs are ignored. */
  runId: number;
  file: File;
  previewUrl: string;
  metadata?: MetadataReport;
  metadataDone: boolean;
  c2pa?: C2paReport;
  c2paDone: boolean;
  forensics?: ForensicsReport;
  forensicsError?: string;
  models: Record<string, ModelState>;
  workerDone: boolean;
}

export type AnalysisAction =
  | { type: 'start'; runId: number; file: File; previewUrl: string }
  | { type: 'metadata'; runId: number; metadata?: MetadataReport }
  | { type: 'c2pa'; runId: number; report: C2paReport }
  | { type: 'worker'; runId: number; message: WorkerResponse }
  | { type: 'reset' };

function applyWorkerMessage(state: AnalysisState, message: WorkerResponse): AnalysisState {
  switch (message.type) {
    case 'forensics':
      return { ...state, forensics: message.report };
    case 'forensics-error':
      return { ...state, forensicsError: message.message };
    case 'model':
      return { ...state, models: { ...state.models, [message.modelId]: { pAI: message.pAI, ms: message.ms } } };
    case 'model-error':
      return { ...state, models: { ...state.models, [message.modelId]: { error: message.message } } };
    case 'done':
      return { ...state, workerDone: true };
    default:
      return state;
  }
}

export function analysisReducer(state: AnalysisState | null, action: AnalysisAction): AnalysisState | null {
  if (action.type === 'reset') return null;
  if (action.type === 'start') {
    return {
      runId: action.runId,
      file: action.file,
      previewUrl: action.previewUrl,
      metadataDone: false,
      c2paDone: false,
      models: {},
      workerDone: false,
    };
  }
  if (!state || action.runId !== state.runId) return state;
  switch (action.type) {
    case 'metadata':
      return { ...state, metadata: action.metadata, metadataDone: true };
    case 'c2pa':
      return { ...state, c2pa: action.report, c2paDone: true };
    case 'worker':
      return applyWorkerMessage(state, action.message);
  }
}

// ---------- Selectors ----------

export function selectModelResults(state: AnalysisState): ModelResult[] {
  return MODELS.flatMap((model) => {
    const result = state.models[model.id];
    return result?.pAI == null ? [] : [{ id: model.id, pAI: result.pAI, ms: result.ms ?? 0 }];
  });
}

export function selectVerdict(state: AnalysisState): Verdict {
  return computeVerdict({ metadata: state.metadata, c2pa: state.c2pa, models: selectModelResults(state) });
}

export function selectSignals(state: AnalysisState): Signal[] {
  return allSignals(state);
}

export function isProvenanceDone(state: AnalysisState): boolean {
  return state.metadataDone && state.c2paDone;
}

export function isPending(state: AnalysisState): boolean {
  return !(state.workerDone && isProvenanceDone(state));
}

export function selectStage(state: AnalysisState): string | undefined {
  if (!isProvenanceDone(state)) return 'Reading metadata and Content Credentials…';
  if (!state.workerDone) return 'Running neural detectors…';
  return undefined;
}

/** The model currently being downloaded or run, if any. */
export function selectActiveModel(state: AnalysisState): string | undefined {
  if (state.workerDone) return undefined;
  return MODELS.find((model) => {
    const result = state.models[model.id];
    return result?.pAI == null && !result?.error;
  })?.id;
}
