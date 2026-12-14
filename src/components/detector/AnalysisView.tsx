import { CloudDownload, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  type AnalysisState,
  isPending,
  isProvenanceDone,
  selectActiveModel,
  selectSignals,
  selectStage,
  selectVerdict,
} from '@/lib/analysis/state';
import type { Download } from '@/lib/analysis/use-image-analysis';
import type { OfflinePreparation } from '@/pwa/use-pwa';
import { C2paCard } from './C2paCard';
import { Dropzone } from './Dropzone';
import { EvidenceList } from './EvidenceList';
import { ImageViewer } from './ImageViewer';
import { GenerationParams, MetadataTable } from './MetadataTable';
import { ModelsCard } from './ModelsCard';
import { VerdictCard } from './VerdictCard';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

interface Props {
  state: AnalysisState;
  downloads: Record<string, Download>;
  onFile: (file: File) => void;
  offline: { status: OfflinePreparation; prepare: () => void };
}

export function AnalysisView({ state, downloads, onFile, offline }: Props) {
  const { metadata } = state;
  return (
    <main className="grid flex-1 items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <h1 className="sr-only">Analysis of {state.file.name}</h1>
      <aside className="space-y-4 lg:sticky lg:top-6">
        <ImageViewer
          src={state.previewUrl}
          name={state.file.name}
          forensics={state.forensics}
          forensicsError={state.forensicsError}
        />
        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span className="truncate" title={state.file.name}>
            {state.file.name}
          </span>
          <span className="shrink-0">
            {formatBytes(state.file.size)}
            {metadata?.width ? ` · ${metadata.width}×${metadata.height}` : ''}
          </span>
        </div>
        <Dropzone onFile={onFile} compact />
        {offline.status !== 'done' && (
          <Button
            variant="outline"
            className="w-full"
            onClick={offline.prepare}
            disabled={offline.status === 'working'}
          >
            {offline.status === 'working' ? <Loader2 className="animate-spin" /> : <CloudDownload />}
            Make available offline
          </Button>
        )}
      </aside>

      <div className="space-y-4">
        <VerdictCard verdict={selectVerdict(state)} pending={isPending(state)} stage={selectStage(state)} />
        <ModelsCard states={state.models} downloads={downloads} activeModel={selectActiveModel(state)} />
        <EvidenceList signals={selectSignals(state)} loading={!isProvenanceDone(state)} />
        <C2paCard report={state.c2pa} loading={!state.c2paDone} />
        {metadata?.generation && <GenerationParams generation={metadata.generation} />}
        <MetadataTable report={metadata} />
      </div>
    </main>
  );
}
