import { AlertTriangle, BadgeCheck } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { C2paReport } from '@/lib/detect/types';

const VALIDATION_LABEL: Record<string, string> = {
  Trusted: 'Signature trusted',
  Valid: 'Signature valid',
  Invalid: 'Invalid signature',
};

const shortSourceType = (uri?: string) => uri?.split('/').pop();

function Row({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </div>
  );
}

function ManifestDetails({ report }: { report: C2paReport }) {
  return (
    <div className="space-y-4">
      <dl className="divide-y divide-white/5">
        <Row label="Produced by" value={report.claimGenerator} />
        <Row label="Signed by" value={report.issuer} />
        <Row label="Signed at" value={report.signedAt ? new Date(report.signedAt).toLocaleString() : undefined} />
        <Row label="Title" value={report.title} />
        <Row label="Ingredients" value={report.ingredients.join(', ') || undefined} />
        <Row label="Manifests" value={String(report.manifestCount)} />
      </dl>
      {report.actions.length > 0 && (
        <section>
          <h4 className="mb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">Recorded actions</h4>
          <ul className="space-y-1">
            {report.actions.map((a, i) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: actions can repeat; the list never reorders
                key={`${a.action}-${i}`}
                className="flex flex-wrap items-center gap-2 rounded-lg bg-white/[0.03] px-3 py-1.5"
              >
                <code className="text-xs text-violet-200">{a.action}</code>
                {a.digitalSourceType && (
                  <Badge variant="outline" className="border-amber-400/30 text-amber-200">
                    {shortSourceType(a.digitalSourceType)}
                  </Badge>
                )}
                {a.softwareAgent && <span className="text-xs text-muted-foreground">via {a.softwareAgent}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {report.validationErrors.length > 0 && (
        <Alert variant="destructive">
          <AlertTriangle aria-hidden="true" />
          <AlertDescription>{report.validationErrors.slice(0, 4).join(' · ')}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

export function C2paCard({ report, loading }: { report?: C2paReport; loading: boolean }) {
  const state = report?.present ? report.validationState : undefined;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BadgeCheck className="size-4 text-violet-300" aria-hidden="true" /> Content Credentials (C2PA)
        </CardTitle>
        <CardDescription>
          Signed provenance used by OpenAI, Adobe, Google, Microsoft, Meta, Leica, Sony, Nikon and others
        </CardDescription>
        {state && (
          <CardAction>
            <Badge
              variant={state === 'Invalid' ? 'destructive' : 'outline'}
              className={state === 'Invalid' ? undefined : 'border-emerald-400/30 text-emerald-300'}
            >
              {VALIDATION_LABEL[state] ?? state}
            </Badge>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-4 w-1/2" aria-label="Verifying manifest" />
        ) : report?.present ? (
          <ManifestDetails report={report} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {report?.error
              ? `Could not read Content Credentials: ${report.error}. `
              : 'No Content Credentials in this file. '}
            Most platforms strip them on upload, so their absence is not evidence either way.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
