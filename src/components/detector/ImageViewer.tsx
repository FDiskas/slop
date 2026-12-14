import { useEffect, useMemo, useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { ForensicsReport } from '@/lib/detect/types';
import { cn } from '@/lib/utils';

type ForensicView = 'ela' | 'noise' | 'spectrum';
type View = 'original' | ForensicView;

export const VIEWS: readonly { id: View; label: string; help: string }[] = [
  { id: 'original', label: 'Original', help: 'The image as uploaded.' },
  {
    id: 'ela',
    label: 'Error levels',
    help: 'Error Level Analysis: the difference after re-saving as JPEG (q=90). Regions with a different compression history, such as pasted or in-painted areas, glow brighter than their surroundings. A uniform glow is normal.',
  },
  {
    id: 'noise',
    label: 'Noise',
    help: 'High-pass noise residual. Camera photos show fine sensor grain everywhere, even in flat areas. Generated images often have unnaturally clean, smooth regions or oddly structured texture.',
  },
  {
    id: 'spectrum',
    label: 'Spectrum',
    help: 'Fourier spectrum of the noise residual (central crop, native resolution). Generator up-sampling can leave a regular grid of bright dots away from the centre. JPEG compression adds dots at 1/8 intervals, and resizing removes the traces. Visual aid only: not used in the score.',
  },
];

/** Object URLs for the forensic PNGs, revoked when the report changes or the viewer unmounts. */
function useForensicUrls(forensics?: ForensicsReport): Record<ForensicView, string> | undefined {
  const urls = useMemo(
    () =>
      forensics && {
        ela: URL.createObjectURL(forensics.ela),
        noise: URL.createObjectURL(forensics.noise),
        spectrum: URL.createObjectURL(forensics.spectrum),
      },
    [forensics]
  );
  useEffect(() => () => urls && Object.values(urls).forEach(URL.revokeObjectURL), [urls]);
  return urls;
}

interface Props {
  src: string;
  name: string;
  forensics?: ForensicsReport;
  forensicsError?: string;
}

export function ImageViewer({ src, name, forensics, forensicsError }: Props) {
  const [view, setView] = useState<View>('original');
  const urls = useForensicUrls(forensics);

  // A new image always opens on the original view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset is keyed on the image source
  useEffect(() => setView('original'), [src]);

  return (
    <Tabs value={view} onValueChange={(v) => setView(v as View)} className="gap-3">
      {VIEWS.map((v) => {
        const url = v.id === 'original' ? src : urls?.[v.id];
        return (
          <TabsContent key={v.id} value={v.id} className="space-y-3">
            <div className="checkerboard relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-2xl ring-1 ring-white/10">
              {url ? (
                <img
                  src={url}
                  alt={v.id === 'original' ? name : `${v.label} view of ${name}`}
                  className={cn(
                    'max-h-full max-w-full object-contain',
                    v.id === 'spectrum' && 'h-full [image-rendering:pixelated]'
                  )}
                />
              ) : (
                <Skeleton className="size-full rounded-none" aria-label="Computing forensic view" />
              )}
            </div>
            <p className="min-h-[3rem] text-xs leading-relaxed text-muted-foreground">
              {forensicsError && v.id !== 'original' ? `Forensic views unavailable: ${forensicsError}` : v.help}
            </p>
          </TabsContent>
        );
      })}
      <TabsList className="order-first grid w-full grid-cols-4">
        {VIEWS.map((v) => (
          <TabsTrigger key={v.id} value={v.id} disabled={v.id !== 'original' && !urls}>
            {v.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
