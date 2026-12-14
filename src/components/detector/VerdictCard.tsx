import { CheckCircle2, CircleHelp, Loader2, ShieldAlert, ShieldCheck, Sparkles, Wand2 } from 'lucide-react';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import type { Verdict, VerdictKind } from '@/lib/detect/types';
import { cn } from '@/lib/utils';
import { verdictTone } from './theme';

const ICONS: Record<VerdictKind, typeof Sparkles> = {
  'ai-declared': Sparkles,
  'likely-ai': ShieldAlert,
  'ai-edited': Wand2,
  'possibly-ai': ShieldAlert,
  uncertain: CircleHelp,
  'likely-real': CheckCircle2,
  'verified-capture': ShieldCheck,
};

const ARC_RADIUS = 52;
const ARC_LENGTH = Math.PI * ARC_RADIUS;

export function Gauge({ value, color, dimmed }: { value: number; color: string; dimmed: boolean }) {
  const percent = Math.round(value * 100);
  return (
    // biome-ignore lint/a11y/useSemanticElements: <meter> cannot hold the custom SVG gauge
    <div
      className="relative h-[84px] w-[140px] shrink-0"
      role="meter"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label="AI likelihood"
    >
      <svg viewBox="0 0 140 80" className="h-full w-full overflow-visible" aria-hidden="true">
        <path
          d="M18 70 A52 52 0 0 1 122 70"
          fill="none"
          stroke="currentColor"
          strokeWidth="12"
          strokeLinecap="round"
          className="text-white/10"
        />
        <path
          d="M18 70 A52 52 0 0 1 122 70"
          fill="none"
          stroke={color}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={ARC_LENGTH}
          strokeDashoffset={ARC_LENGTH * (1 - value)}
          opacity={dimmed ? 0.5 : 1}
          className="transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <div className="text-2xl font-semibold tabular-nums">{percent}%</div>
        <div className="-mt-0.5 text-[10px] tracking-wider text-muted-foreground uppercase">AI likelihood</div>
      </div>
    </div>
  );
}

interface Props {
  verdict: Verdict;
  pending: boolean;
  stage?: string;
}

export function VerdictCard({ verdict, pending, stage }: Props) {
  const tone = verdictTone(verdict.kind);
  const Icon = ICONS[verdict.kind];
  return (
    <Card className={cn('gap-4', tone.surface)} aria-live="polite" aria-busy={pending}>
      <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <Gauge value={verdict.score} color={tone.stroke} dimmed={pending} />
        <div className="min-w-0 flex-1 space-y-1.5">
          <h2 className={cn('flex items-center gap-2 text-2xl font-semibold tracking-tight', tone.text)}>
            <Icon className="size-6 shrink-0" aria-hidden="true" />
            {verdict.title}
          </h2>
          <p className="text-sm text-foreground/80">{verdict.summary}</p>
          {pending && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {stage ?? 'Analysing…'} The verdict may
              still change.
            </p>
          )}
        </div>
      </CardContent>
      {verdict.reasons.length > 0 && (
        <CardFooter className="border-t border-white/10">
          <ul className="space-y-1 text-sm text-foreground/80">
            {verdict.reasons.map((reason) => (
              <li key={reason} className="flex gap-2">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-current opacity-60" aria-hidden="true" />
                <span>{reason}</span>
              </li>
            ))}
          </ul>
        </CardFooter>
      )}
    </Card>
  );
}
