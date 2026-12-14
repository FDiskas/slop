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
/** Share of the detector mean in the ensemble score; the rest is the most confident detector. */
const MEAN_WEIGHT = 0.5;
/** Disagreement needs at least two detectors. */
const MIN_DETECTORS_TO_DISAGREE = 2;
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
  const scores = results.map((result) => result.pAI);
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  return MEAN_WEIGHT * mean + (1 - MEAN_WEIGHT) * Math.max(...scores);
}

export function detectorsDisagree(results: readonly ModelResult[]): boolean {
  if (results.length < MIN_DETECTORS_TO_DISAGREE) return false;
  const scores = results.map((result) => result.pAI);
  return Math.max(...scores) - Math.min(...scores) > DISAGREEMENT;
}

export function allSignals({ metadata, c2pa }: Pick<VerdictInput, 'metadata' | 'c2pa'>): Signal[] {
  return [...(c2pa?.signals ?? []), ...(metadata?.signals ?? [])];
}

const isDecisive = (signal: Signal) => signal.strength === 'conclusive' || signal.strength === 'strong';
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

interface VerdictDetails {
  score: number;
  modelScore?: number;
  reasons: string[];
  /** Replaces the standard summary of the verdict kind. */
  summary?: string;
}

function verdictOf(kind: VerdictKind, { summary, ...details }: VerdictDetails): Verdict {
  return { kind, ...COPY[kind], ...(summary ? { summary } : {}), ...details };
}

export function bandFor(score: number): VerdictKind {
  if (score >= THRESHOLDS.likelyAi) return 'likely-ai';
  if (score >= THRESHOLDS.possiblyAi) return 'possibly-ai';
  if (score >= THRESHOLDS.uncertain) return 'uncertain';
  return 'likely-real';
}

/** Everything the verdict rules look at, derived once. */
interface Evidence {
  signals: Signal[];
  modelScore?: number;
  disagree: boolean;
  /** "Neural detectors: …" line, when the detectors ran. */
  detectorReasons: string[];
}

function gatherEvidence(input: VerdictInput): Evidence {
  const modelScore = ensembleScore(input.models);
  const disagree = detectorsDisagree(input.models);
  const detectorReasons =
    modelScore == null
      ? []
      : [`Neural detectors: ${percent(modelScore)} AI likelihood${disagree ? ' (detectors disagree)' : ''}.`];
  return { signals: allSignals(input), modelScore, disagree, detectorReasons };
}

/** Score used by the provenance rules when the detectors did not run. */
const UNKNOWN_SCORE = 0.5;
const MAX_LISTED_REASONS = 3;

type Rule = (evidence: Evidence) => Verdict | undefined;

/** A declaration in the file's metadata (AI generation or AI editing) decides the verdict. */
function declaredRule(direction: 'ai' | 'ai-edit', kind: VerdictKind, floor: number): Rule {
  return ({ signals, modelScore, detectorReasons }) => {
    const declared = signals.filter((s) => s.direction === direction && isDecisive(s));
    if (!declared.length) return undefined;
    return verdictOf(kind, {
      score: Math.max(floor, modelScore ?? UNKNOWN_SCORE),
      modelScore,
      reasons: [...declared.slice(0, MAX_LISTED_REASONS).map((s) => s.title), ...detectorReasons],
    });
  };
}

const isSignedCapture = (s: Signal) => s.source === 'c2pa' && s.direction === 'real' && s.strength === 'strong';

/** A validly signed camera capture the detectors don't strongly contradict. */
const verifiedCaptureRule: Rule = ({ signals, modelScore, detectorReasons }) => {
  const capture = signals.find(isSignedCapture);
  const score = modelScore ?? UNKNOWN_SCORE;
  if (!capture || score >= CAPTURE_OVERRIDE) return undefined;
  return verdictOf('verified-capture', {
    score: Math.min(score, CAPTURE_CEILING),
    modelScore,
    reasons: [capture.title, ...detectorReasons],
  });
};

const noEvidenceRule: Rule = ({ modelScore }) =>
  modelScore == null
    ? {
        kind: 'uncertain',
        title: 'Not enough evidence',
        summary: 'No provenance metadata was found and the neural detectors did not run.',
        score: UNKNOWN_SCORE,
        reasons: [],
      }
    : undefined;

const DISAGREEMENT_SUMMARY = 'One detector is confident this is AI-generated; the other is not. Treat it with caution.';

/** The detector ensemble, nudged down by real camera EXIF. */
function detectorVerdict({ signals, modelScore = UNKNOWN_SCORE, disagree, detectorReasons }: Evidence): Verdict {
  const cameraExif = signals.find((s) => s.id === 'camera' && s.strength === 'moderate');
  const score = cameraExif ? modelScore * CAMERA_EXIF_FACTOR : modelScore;
  const cameraReason = cameraExif ? [`${cameraExif.title} — camera EXIF slightly lowers the AI likelihood.`] : [];
  const kind = bandFor(score);
  return verdictOf(kind, {
    score,
    modelScore,
    reasons: [...detectorReasons, ...cameraReason],
    summary: kind === 'possibly-ai' && disagree ? DISAGREEMENT_SUMMARY : undefined,
  });
}

/** Provenance rules, strongest first; the first that applies decides. */
const RULES: readonly Rule[] = [
  declaredRule('ai', 'ai-declared', DECLARED_FLOOR.generated),
  declaredRule('ai-edit', 'ai-edited', DECLARED_FLOOR.edited),
  verifiedCaptureRule,
  noEvidenceRule,
];

/** Turns provenance signals and detector scores into one explained verdict. */
export function computeVerdict(input: VerdictInput): Verdict {
  const evidence = gatherEvidence(input);
  for (const rule of RULES) {
    const verdict = rule(evidence);
    if (verdict) return verdict;
  }
  return detectorVerdict(evidence);
}
