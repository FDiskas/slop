/** How often an open tab asks the server for a new release. */
export const UPDATE_INTERVAL_MS = 30 * 60 * 1000;
export const SW_PATH = 'sw.js';

export interface ServiceWorkerEvents {
  /** First install finished: the app now works offline. */
  onOfflineReady?: () => void;
  /** A new release took control of this page; reload to use it. */
  onUpdated?: () => void;
}

interface Env {
  navigator: Navigator;
  document: Document;
  setInterval: (fn: () => void, ms: number) => unknown;
}

const browserEnv = (): Env => ({
  navigator,
  document,
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
});

/**
 * Registers sw.js and keeps it fresh. A new release is detected on load, every
 * 30 minutes and whenever the tab becomes visible; the new worker activates
 * itself (skipWaiting + clients.claim), and `onUpdated` fires when it takes over.
 * Returns false when service workers are unavailable.
 */
export function registerServiceWorker(events: ServiceWorkerEvents, env: Env = browserEnv()): boolean {
  const container = env.navigator.serviceWorker;
  if (!container) return false;

  let controlled = Boolean(container.controller);
  container.addEventListener('controllerchange', () => {
    if (controlled) events.onUpdated?.();
    else events.onOfflineReady?.();
    controlled = true;
  });

  container
    .register(SW_PATH, { scope: './', updateViaCache: 'none' })
    .then((registration) => {
      const check = () => registration.update().catch(() => {});
      env.setInterval(check, UPDATE_INTERVAL_MS);
      env.document.addEventListener('visibilitychange', () => {
        if (env.document.visibilityState === 'visible') check();
      });
    })
    .catch((e) => console.warn('Service worker registration failed', e));
  return true;
}
