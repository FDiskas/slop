import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { readContentCredentials } from '../detect/c2pa';
import { EMPTY_C2PA } from '../detect/c2pa-summary';
import { detectorClient } from '../detect/client';
import { analyzeMetadata } from '../detect/metadata';
import type { WorkerResponse } from '../detect/protocol';
import type { C2paReport, MetadataReport } from '../detect/types';
import { analysisReducer } from './state';

export interface Download {
  loaded: number;
  total: number;
}

/** Side effects the hook depends on; injectable for tests. */
export interface AnalysisDeps {
  readMetadata: (file: File) => Promise<MetadataReport>;
  readC2pa: (file: File) => Promise<C2paReport>;
  runWorker: (file: File, onMessage: (m: WorkerResponse) => void) => () => void;
  createPreviewUrl: (file: File) => string;
  revokePreviewUrl: (url: string) => void;
}

export const defaultAnalysisDeps: AnalysisDeps = {
  readMetadata: async (file) => analyzeMetadata(await file.arrayBuffer()),
  readC2pa: readContentCredentials,
  runWorker: (file, onMessage) => detectorClient.analyze(file, onMessage),
  createPreviewUrl: (file) => URL.createObjectURL(file),
  revokePreviewUrl: (url) => URL.revokeObjectURL(url),
};

/** Runs metadata, C2PA and the worker in parallel for each selected image. */
export function useImageAnalysis(deps: AnalysisDeps = defaultAnalysisDeps) {
  const [state, dispatch] = useReducer(analysisReducer, null);
  const [downloads, setDownloads] = useState<Record<string, Download>>({});
  const runRef = useRef(0);
  const unsubscribeRef = useRef<() => void>(() => {});
  const previewRef = useRef<string | null>(null);

  const analyze = useCallback(
    (file: File) => {
      unsubscribeRef.current();
      if (previewRef.current) deps.revokePreviewUrl(previewRef.current);
      const runId = ++runRef.current;
      const previewUrl = deps.createPreviewUrl(file);
      previewRef.current = previewUrl;
      dispatch({ type: 'start', runId, file, previewUrl });

      deps
        .readMetadata(file)
        .then((metadata) => dispatch({ type: 'metadata', runId, metadata }))
        .catch((e) => {
          console.error(e);
          dispatch({ type: 'metadata', runId });
        });

      deps
        .readC2pa(file)
        .then((report) => dispatch({ type: 'c2pa', runId, report }))
        .catch((e) => dispatch({ type: 'c2pa', runId, report: { ...EMPTY_C2PA, error: String(e) } }));

      unsubscribeRef.current = deps.runWorker(file, (message) => {
        if (message.type === 'progress') {
          setDownloads((d) => ({ ...d, [message.modelId]: { loaded: message.loaded, total: message.total } }));
        } else {
          dispatch({ type: 'worker', runId, message });
        }
      });
    },
    [deps]
  );

  const reset = useCallback(() => {
    unsubscribeRef.current();
    if (previewRef.current) deps.revokePreviewUrl(previewRef.current);
    previewRef.current = null;
    dispatch({ type: 'reset' });
  }, [deps]);

  useEffect(() => () => unsubscribeRef.current(), []);

  return { state, downloads, analyze, reset };
}
