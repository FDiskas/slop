/** Which way a piece of evidence points. */
export type Direction = 'ai' | 'ai-edit' | 'real' | 'neutral';

/** How much a piece of evidence should move the verdict. */
export type Strength = 'conclusive' | 'strong' | 'moderate' | 'weak' | 'info';

export type SignalSource = 'c2pa' | 'xmp' | 'iptc' | 'exif' | 'png' | 'jpeg' | 'webp' | 'file';

/** One human-readable finding, e.g. "IPTC DigitalSourceType = trainedAlgorithmicMedia". */
export interface Signal {
  id: string;
  title: string;
  detail?: string;
  direction: Direction;
  strength: Strength;
  source: SignalSource;
}

export interface MetaField {
  group: string;
  key: string;
  value: string;
}

export interface GenerationInfo {
  /** Generator that wrote the parameters, e.g. "ComfyUI". */
  tool: string;
  /** Prompt / settings exactly as embedded. */
  text: string;
}

export interface MetadataReport {
  format: string;
  width?: number;
  height?: number;
  /** True when the file carries a C2PA / JUMBF payload (read in detail by the C2PA reader). */
  hasC2paPayload: boolean;
  signals: Signal[];
  fields: MetaField[];
  /** Embedded generation prompt / parameters, when present (Stable Diffusion, ComfyUI, Midjourney…). */
  generation?: GenerationInfo;
}

export interface C2paAction {
  action: string;
  digitalSourceType?: string;
  softwareAgent?: string;
  when?: string;
  description?: string;
}

export interface C2paReport {
  present: boolean;
  error?: string;
  claimGenerator?: string;
  issuer?: string;
  signedAt?: string;
  title?: string;
  validationState?: string;
  validationErrors: string[];
  actions: C2paAction[];
  ingredients: string[];
  manifestCount: number;
  signals: Signal[];
  raw?: unknown;
}

export interface ModelInfo {
  id: string;
  /** How inputs are prepared: custom Community Forensics pipeline, or the repo's own image processor. */
  preprocess: 'community-forensics' | 'processor';
  name: string;
  repo: string;
  dtype: string;
  sizeMB: number;
  arch: string;
  description: string;
  license: string;
  url: string;
}

export interface ModelResult {
  id: string;
  /** Probability (0–1) the image is AI-generated according to this model. */
  pAI: number;
  ms: number;
}

export interface ForensicsReport {
  /** Error Level Analysis heat-map. */
  ela: Blob;
  /** Log-magnitude Fourier spectrum of the high-pass noise residual. */
  spectrum: Blob;
  /** Amplified noise residual. */
  noise: Blob;
  /** Strength of isolated periodic peaks in the residual spectrum (informational). */
  spectralPeakScore: number;
  /** Number of strong periodic peaks found off the axes. */
  spectralPeaks: number;
  analyzedSize: number;
}

export type VerdictKind =
  'ai-declared' | 'ai-edited' | 'likely-ai' | 'possibly-ai' | 'uncertain' | 'likely-real' | 'verified-capture';

export interface Verdict {
  kind: VerdictKind;
  title: string;
  summary: string;
  /** Overall probability the image is AI-generated (0–1). */
  score: number;
  /** Combined score of the neural detectors only (0–1), when available. */
  modelScore?: number;
  reasons: string[];
}
