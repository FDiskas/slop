import { ListChecks } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { Signal } from '@/lib/detect/types';
import { cn } from '@/lib/utils';
import { DIRECTION_LABEL, STRENGTH_LABEL, STRENGTH_ORDER } from './theme';

export function sortSignals(signals: readonly Signal[]): Signal[] {
  return [...signals].sort((a, b) => STRENGTH_ORDER[a.strength] - STRENGTH_ORDER[b.strength]);
}

export function EvidenceList({ signals, loading }: { signals: Signal[]; loading: boolean }) {
  const sorted = sortSignals(signals);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ListChecks className="size-4 text-violet-300" aria-hidden="true" /> Provenance & metadata evidence
        </CardTitle>
        <CardDescription>
          C2PA Content Credentials, IPTC Digital Source Type, EXIF/XMP and generator parameters embedded in the file
        </CardDescription>
      </CardHeader>
      <CardContent>
        {sorted.length === 0 ? (
          loading ? (
            <div className="space-y-2" role="status" aria-label="Reading metadata">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No provenance signals found.</p>
          )
        ) : (
          <ul className="divide-y divide-white/5">
            {sorted.map((s) => (
              <li key={s.id} className="flex gap-3 py-2.5 first:pt-0 last:pb-0">
                <span
                  className={cn('mt-1.5 size-2 shrink-0 rounded-full', DIRECTION_LABEL[s.direction].dot)}
                  title={DIRECTION_LABEL[s.direction].label}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="text-sm font-medium">
                      <span className="sr-only">{DIRECTION_LABEL[s.direction].label}: </span>
                      {s.title}
                    </span>
                    <Badge variant="secondary" className="text-[10px] tracking-wide uppercase">
                      {s.source} · {STRENGTH_LABEL[s.strength]}
                    </Badge>
                  </div>
                  {s.detail && <p className="mt-0.5 text-xs break-words text-muted-foreground">{s.detail}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
