import { AlertTriangle, BrainCircuit, CloudDownload, ExternalLink, Loader2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import type { ModelState } from '@/lib/analysis/state';
import type { Download } from '@/lib/analysis/use-image-analysis';
import { MODELS } from '@/lib/detect/model-info';
import type { ModelInfo } from '@/lib/detect/types';
import { scoreTone } from './theme';

export const TOTAL_MODEL_MB = MODELS.reduce((sum, m) => sum + m.sizeMB, 0);

const isDownloading = (d?: Download): d is Download => Boolean(d && d.loaded < d.total);

function ModelStatus({ state, download, active }: { state: ModelState; download?: Download; active: boolean }) {
  if (state.pAI != null) {
    return <span className={`font-semibold ${scoreTone(state.pAI).text}`}>{(state.pAI * 100).toFixed(1)}% AI</span>;
  }
  if (state.error) {
    return (
      <span className="inline-flex items-center gap-1 text-rose-300">
        <AlertTriangle className="size-3.5" aria-hidden="true" /> failed
      </span>
    );
  }
  if (!active) return <span className="text-muted-foreground">queued</span>;
  return (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
      {isDownloading(download) ? `downloading ${Math.round((download.loaded / download.total) * 100)}%` : 'analysing'}
    </span>
  );
}

function ModelBar({ state, download, active }: { state: ModelState; download?: Download; active: boolean }) {
  if (state.pAI != null) {
    return (
      <Progress
        value={Math.max(2, state.pAI * 100)}
        indicatorClassName={scoreTone(state.pAI).bar}
        aria-label="AI probability"
      />
    );
  }
  if (isDownloading(download)) {
    return (
      <Progress
        value={(download.loaded / download.total) * 100}
        indicatorClassName="bg-violet-400/70"
        aria-label="Download"
      />
    );
  }
  return <Progress value={0} className={active ? 'animate-pulse' : undefined} aria-hidden="true" />;
}

function ModelRow({
  model,
  state,
  download,
  active,
}: {
  model: ModelInfo;
  state: ModelState;
  download?: Download;
  active: boolean;
}) {
  return (
    <li className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <a
            href={model.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-sm font-medium hover:underline"
          >
            {model.name}
            <ExternalLink className="size-3 opacity-60" aria-hidden="true" />
          </a>
          <Badge variant="outline" className="ml-2 text-muted-foreground">
            {model.arch}
          </Badge>
        </div>
        <div className="shrink-0 text-sm tabular-nums">
          <ModelStatus state={state} download={download} active={active} />
        </div>
      </div>
      <ModelBar state={state} download={download} active={active} />
      <p className="text-xs text-muted-foreground">
        {model.description}{' '}
        <span className="opacity-70">
          · {model.license} · {model.sizeMB} MB{state.ms != null ? ` · ${Math.round(state.ms)} ms` : ''}
        </span>
      </p>
      {state.error && <p className="text-xs text-rose-300">{state.error}</p>}
    </li>
  );
}

interface Props {
  states: Record<string, ModelState>;
  downloads: Record<string, Download>;
  activeModel?: string;
}

export function ModelsCard({ states, downloads, activeModel }: Props) {
  const downloading = Object.values(downloads).some(isDownloading);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BrainCircuit className="size-4 text-violet-300" aria-hidden="true" /> Neural detectors
        </CardTitle>
        <CardDescription>
          Two independently trained detectors running locally with ONNX Runtime Web (WebAssembly)
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="space-y-5">
          {MODELS.map((m) => (
            <ModelRow
              key={m.id}
              model={m}
              state={states[m.id] ?? {}}
              download={downloads[m.id]}
              active={m.id === activeModel}
            />
          ))}
        </ul>
        {downloading && (
          <Alert>
            <CloudDownload aria-hidden="true" />
            <AlertDescription>
              First run downloads the models (~{TOTAL_MODEL_MB} MB) from Hugging Face. Your browser caches them, so
              later checks start instantly and work offline.
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
