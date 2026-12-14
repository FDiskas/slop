import { AnalysisView } from '@/components/detector/AnalysisView';
import { Landing } from '@/components/landing/Landing';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { isPending } from '@/lib/analysis/state';
import { type AnalysisDeps, defaultAnalysisDeps, useImageAnalysis } from '@/lib/analysis/use-image-analysis';
import { useLaunchQueue, useOfflinePreparation, useOnlineStatus, useServiceWorker } from '@/pwa/use-pwa';

export function App({ deps = defaultAnalysisDeps }: { deps?: AnalysisDeps }) {
  const { state, downloads, analyze, reset } = useImageAnalysis(deps);
  const online = useOnlineStatus();
  const { offlineReady } = useServiceWorker({ busy: state ? isPending(state) : false });
  const offline = useOfflinePreparation();
  useLaunchQueue(analyze);

  return (
    <TooltipProvider>
      <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-4 py-6 sm:px-6 lg:py-10">
        <SiteHeader online={online} offlineReady={offlineReady} onHome={state ? reset : undefined} />
        {state ? (
          <AnalysisView state={state} downloads={downloads} onFile={analyze} offline={offline} />
        ) : (
          <Landing onFile={analyze} />
        )}
        <SiteFooter />
      </div>
      <Toaster position="bottom-center" />
    </TooltipProvider>
  );
}

export default App;
