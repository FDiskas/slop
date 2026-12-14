import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { C2PA_WASM_PATH } from '../lib/detect/c2pa';
import { detectorClient } from '../lib/detect/client';
import { registerServiceWorker } from './register';

const isProduction = process.env.NODE_ENV === 'production';

function subscribeOnline(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

/** `navigator.onLine`, re-rendering on change. Assumed online while prerendering. */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true
  );
}

export interface ServiceWorkerOptions {
  /** An analysis is running: don't reload under the user's feet. */
  busy: boolean;
  /** Defaults to production builds only (the dev server has no sw.js). */
  enabled?: boolean;
  register?: typeof registerServiceWorker;
  reload?: () => void;
}

const reloadPage = () => window.location.reload();

/**
 * Registers the service worker and reacts to its lifecycle: a toast when the
 * app first becomes available offline, and an automatic reload when a new
 * release takes over – unless an analysis is in progress, in which case the
 * user is offered a reload instead.
 */
export function useServiceWorker({
  busy,
  enabled = isProduction,
  register = registerServiceWorker,
  reload = reloadPage,
}: ServiceWorkerOptions) {
  const [offlineReady, setOfflineReady] = useState(false);
  const busyRef = useRef(busy);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    if (!(enabled && 'serviceWorker' in navigator)) return;
    setOfflineReady(Boolean(navigator.serviceWorker.controller));
    register({
      onOfflineReady: () => {
        setOfflineReady(true);
        toast.success('Ready to work offline');
      },
      onUpdated: () => {
        if (!busyRef.current) {
          reload();
          return;
        }
        toast('A new version of Slop Detector is ready', {
          duration: Number.POSITIVE_INFINITY,
          action: { label: 'Reload', onClick: reload },
        });
      },
    });
  }, [enabled, register, reload]);

  return { offlineReady };
}

export type OfflinePreparation = 'idle' | 'working' | 'done' | 'error';

export interface OfflineDeps {
  /** Asks the browser not to evict the cached models under storage pressure. */
  persistStorage: () => Promise<unknown>;
  /** Downloads everything an analysis needs into the browser's caches. */
  download: () => Promise<unknown>;
}

async function fetchAsset(path: string): Promise<ArrayBuffer> {
  const response = await fetch(new URL(path, document.baseURI));
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.arrayBuffer();
}

export const defaultOfflineDeps: OfflineDeps = {
  persistStorage: async () => navigator.storage?.persist?.().catch(() => false),
  // The service worker caches the C2PA verifier; transformers.js caches the models.
  download: () => Promise.all([fetchAsset(C2PA_WASM_PATH), detectorClient.preload()]),
};

/**
 * Downloads both models and the C2PA verifier and asks the browser to keep
 * them, so the next check works without a network.
 */
export function useOfflinePreparation(deps: OfflineDeps = defaultOfflineDeps) {
  const [status, setStatus] = useState<OfflinePreparation>('idle');

  const prepare = useCallback(async () => {
    setStatus('working');
    try {
      await deps.persistStorage();
      await deps.download();
      setStatus('done');
      toast.success('Models downloaded. Checks now work offline.');
    } catch (e) {
      setStatus('error');
      toast.error(`Download failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [deps]);

  return { status, prepare };
}

interface LaunchParams {
  files: FileSystemFileHandle[];
}
interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

/** Opens images passed via the OS "Open with…" menu to the installed app (manifest file_handlers). */
export function useLaunchQueue(onFile: (file: File) => void) {
  useEffect(() => {
    const queue = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue;
    queue?.setConsumer(async ({ files }) => {
      const handle = files[0];
      if (handle) onFile(await handle.getFile());
    });
  }, [onFile]);
}
