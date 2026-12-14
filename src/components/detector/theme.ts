import type { Direction, Strength, VerdictKind } from '@/lib/detect/types';
import { THRESHOLDS } from '@/lib/detect/verdict';

type Tone = 'ai' | 'edit' | 'neutral' | 'real';

const TONES: Record<Tone, { text: string; surface: string; stroke: string; bar: string }> = {
  ai: { text: 'text-rose-300', surface: 'border-rose-400/40 bg-rose-500/10', stroke: '#fb7185', bar: 'bg-rose-400' },
  edit: {
    text: 'text-amber-300',
    surface: 'border-amber-400/40 bg-amber-500/10',
    stroke: '#fbbf24',
    bar: 'bg-amber-400',
  },
  neutral: {
    text: 'text-slate-200',
    surface: 'border-slate-400/30 bg-slate-500/10',
    stroke: '#94a3b8',
    bar: 'bg-slate-400',
  },
  real: {
    text: 'text-emerald-300',
    surface: 'border-emerald-400/40 bg-emerald-500/10',
    stroke: '#34d399',
    bar: 'bg-emerald-400',
  },
};

const VERDICT_TONE: Record<VerdictKind, Tone> = {
  'ai-declared': 'ai',
  'likely-ai': 'ai',
  'ai-edited': 'edit',
  'possibly-ai': 'edit',
  uncertain: 'neutral',
  'likely-real': 'real',
  'verified-capture': 'real',
};

export const verdictTone = (kind: VerdictKind) => TONES[VERDICT_TONE[kind]];

/** Colour for a 0–1 AI probability, using the same bands as the verdict. */
export function scoreTone(p: number) {
  if (p >= THRESHOLDS.likelyAi) return TONES.ai;
  if (p >= THRESHOLDS.possiblyAi) return TONES.edit;
  if (p >= THRESHOLDS.uncertain) return TONES.neutral;
  return TONES.real;
}

export const DIRECTION_LABEL: Record<Direction, { dot: string; label: string }> = {
  ai: { dot: 'bg-rose-400', label: 'Points to AI' },
  'ai-edit': { dot: 'bg-amber-400', label: 'AI editing' },
  real: { dot: 'bg-emerald-400', label: 'Points to authentic' },
  neutral: { dot: 'bg-slate-400', label: 'Context' },
};

export const STRENGTH_LABEL: Record<Strength, string> = {
  conclusive: 'Conclusive',
  strong: 'Strong',
  moderate: 'Moderate',
  weak: 'Weak',
  info: 'Info',
};

export const STRENGTH_ORDER: Record<Strength, number> = { conclusive: 0, strong: 1, moderate: 2, weak: 3, info: 4 };
