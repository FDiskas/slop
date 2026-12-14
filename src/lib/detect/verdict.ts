import type { C2paReport, MetadataReport, ModelResult, Signal, Verdict, VerdictKind } from './types';

/** Score bands for detector-based verdicts (probability the image is AI-generated). */
export const THRESHOLDS = { likelyAi: 0.8, possiblyAi: 0.55, uncertain: 0.3 } as const;
/** Minimum score for a declared AI edit / AI generation verdict. */
const DECLARED_FLOOR = { generated: 0.97, edited: 0.75 } as const;
/** A signed camera capture is trusted unless the detectors are this confident it is AI. */
const CAPTURE_OVERRIDE = 0.8;
const CAPTURE_CEILING = 0.1;
/** Real camera EXIF is moderate evidence (it can be copied or forged). */
const CAMERA_EXIF_FACTOR = 0.85;
/** Detector spread above which they are said to disagree. */
const DISAGREEMENT = 0.6;

export interface VerdictInput {
  metadata?: MetadataReport;
  c2pa?: C2paReport;
  models: ModelResult[];
}

/**
 * Combines detector probabilities, leaning towards the most confident one
 * (half mean, half max): each model catches generators the other misses,
 * while both stay near 0 on real photos.
 */
export function ensembleScore(results: readonly ModelResult[]): number | undefined {
  if (!results.length) return undefined;
  const ps = results.map((r) => r.pAI);
  const mean = ps.reduce((a, b) => a + b, 0) / ps.length;
  return 0.5 * mean + 0.5 * Math.max(...ps);
}

export function detectorsDisagree(results: readonly ModelResult[]): boolean {
  if (results.length < 2) return false;
  const ps = results.map((r) => r.pAI);
  return Math.max(...ps) - Math.min(...ps) > DISAGREEMENT;
}

export function allSignals({ metadata, c2pa }: Pick<VerdictInput, 'metadata' | 'c2pa'>): Signal[] {
  return [...(c2pa?.signals ?? []), ...(metadata?.signals ?? [])];
}

const isDecisive = (s: Signal) => s.strength === 'conclusive' || s.strength === 'strong';
const percent = (x: number) => `${Math.round(x * 100)}%`;

const COPY: Record<VerdictKind, { title: string; summary: string }> = {
  'ai-declared': {
    title: 'AI-generated',
    summary: "The file's own metadata declares it was made with a generative AI tool.",
  },
  'ai-edited': {
    title: 'Contains AI-generated content',
    summary: 'Metadata shows the image was edited or composited using generative AI.',
  },
  'verified-capture': {
    title: 'Verified camera capture',
    summary: 'Cryptographically signed Content Credentials say this image came from a camera, and the detectors agree.',
  },
  'likely-ai': {
    title: 'Likely AI-generated',
    summary: 'The detectors found strong traces typical of AI image generators.',
  },
  'possibly-ai': {
    title: 'Possibly AI-generated',
    summary: 'The detectors found some traces typical of AI image generators.',
  },
  uncertain: {
    title: 'Inconclusive',
    summary: 'The evidence is mixed. Heavy compression, resizing or editing can hide or mimic generator traces.',
  },
  'likely-real': {
    title: 'Likely authentic',
    summary: 'No AI provenance markers, and the detectors found no traces typical of generated images.',
  },
};

function make(kind: VerdictKind, score: number, modelScore: number | undefined, reasons: string[], summary?: string) {
  return { kind, ...COPY[kind], ...(summary ? { summary } : {}), score, modelScore, reasons } satisfies Verdict;
}

export function bandFor(score: number): VerdictKind {
  if (score >= THRESHOLDS.likelyAi) return 'likely-ai';
  if (score >= THRESHOLDS.possiblyAi) return 'possibly-ai';
  if (score >= THRESHOLDS.uncertain) return 'uncertain';
  return 'likely-real';
}

/** Turns provenance signals and detector scores into one explained verdict. */
export function computeVerdict(input: VerdictInput): Verdict {
  const signals = allSignals(input);
  const modelScore = ensembleScore(input.models);
  const disagree = detectorsDisagree(input.models);
  const detectorReason =
    modelScore == null
      ? []
      : [`Neural detectors: ${percent(modelScore)} AI likelihood${disagree ? ' (detectors disagree)' : ''}.`];
  const ms = modelScore ?? 0.5;

  // 1. The file declares itself AI-generated.
  const declaredAi = signals.filter((s) => s.direction === 'ai' && isDecisive(s));
  if (declaredAi.length) {
    const reasons = [...declaredAi.slice(0, 3).map((s) => s.title), ...detectorReason];
    return make('ai-declared', Math.max(DECLARED_FLOOR.generated, ms), modelScore, reasons);
  }

  // 2. The file declares AI editing / compositing.
  const declaredEdit = signals.filter((s) => s.direction === 'ai-edit' && isDecisive(s));
  if (declaredEdit.length) {
    const reasons = [...declaredEdit.slice(0, 3).map((s) => s.title), ...detectorReason];
    return make('ai-edited', Math.max(DECLARED_FLOOR.edited, ms), modelScore, reasons);
  }

  // 3. A validly signed camera capture the detectors don't strongly contradict.
  const capture = signals.find((s) => s.source === 'c2pa' && s.direction === 'real' && s.strength === 'strong');
  if (capture && ms < CAPTURE_OVERRIDE) {
    return make('verified-capture', Math.min(ms, CAPTURE_CEILING), modelScore, [capture.title, ...detectorReason]);
  }

  // 4. Nothing to go on.
  if (modelScore == null) {
    return {
      kind: 'uncertain',
      title: 'Not enough evidence',
      summary: 'No provenance metadata was found and the neural detectors did not run.',
      score: 0.5,
      reasons: [],
    };
  }

  // 5. Detector ensemble, nudged by camera EXIF.
  const reasons = [...detectorReason];
  let score = modelScore;
  const cameraExif = signals.find((s) => s.id === 'camera' && s.strength === 'moderate');
  if (cameraExif) {
    score *= CAMERA_EXIF_FACTOR;
    reasons.push(`${cameraExif.title} — camera EXIF slightly lowers the AI likelihood.`);
  }
  const kind = bandFor(score);
  const summary =
    kind === 'possibly-ai' && disagree
      ? 'One detector is confident this is AI-generated; the other is not. Treat it with caution.'
      : undefined;
  return make(kind, score, modelScore, reasons, summary);
}
