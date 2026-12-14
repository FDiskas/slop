/// <reference lib="webworker" />
/**
 * Offline-first service worker, generated per release by build.ts.
 *
 * - install: downloads the app shell into a cache named after the release, then
 *   activates immediately (skipWaiting) – no "close all tabs" step.
 * - activate: deletes older releases' caches and takes control of open pages
 *   (clients.claim); the page reloads itself onto the new version (see register.ts).
 * - fetch: app navigations and shell files are served from cache first; large
 *   assets (C2PA WebAssembly) are cached on first use under a content-hashed key.
 *   Everything else, including cross-origin model downloads, goes to the network
 *   (transformers.js caches models itself).
 */
import {
  isAppNavigation,
  obsoleteCaches,
  obsoleteRuntimeKeys,
  RUNTIME_CACHE,
  revisionedUrl,
  type SwManifest,
  shellCacheName,
} from './precache';

declare const self: ServiceWorkerGlobalScope;
/** Injected by build.ts via `define`. */
declare const __SW_MANIFEST__: SwManifest;

const manifest = __SW_MANIFEST__;
const scope = self.registration.scope;
const toAbsolute = (path: string) => new URL(path, scope).href;
const SHELL_CACHE = shellCacheName(manifest.version);
const INDEX_URL = toAbsolute('index.html');
const shellUrls = new Set(manifest.shell.map((e) => toAbsolute(e.url)));
const runtimeEntries = new Map(manifest.runtime.map((e) => [toAbsolute(e.url), e]));

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // `cache: "reload"` bypasses the HTTP cache so the release is internally consistent.
      await cache.addAll(manifest.shell.map((e) => new Request(toAbsolute(e.url), { cache: 'reload' })));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await Promise.all(obsoleteCaches(await caches.keys(), manifest.version).map((name) => caches.delete(name)));
      const runtime = await caches.open(RUNTIME_CACHE);
      const keys = (await runtime.keys()).map((r) => r.url);
      await Promise.all(obsoleteRuntimeKeys(keys, manifest.runtime, scope).map((key) => runtime.delete(key)));
      await self.clients.claim();
    })()
  );
});

async function fromShell(url: string, request: Request): Promise<Response> {
  const cached = await caches.match(url, { cacheName: SHELL_CACHE });
  return cached ?? fetch(request);
}

async function fromRuntime(request: Request, url: string, revision: string): Promise<Response> {
  const cache = await caches.open(RUNTIME_CACHE);
  // Same key shape as obsoleteRuntimeKeys() builds: absolute URL + ?__rev=<hash>.
  const key = revisionedUrl(url, revision);
  const cached = await cache.match(key);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(key, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    if (isAppNavigation(url.pathname)) event.respondWith(fromShell(INDEX_URL, request));
    return;
  }
  const href = `${url.origin}${url.pathname}`;
  if (shellUrls.has(href)) {
    event.respondWith(fromShell(href, request));
    return;
  }
  const runtime = runtimeEntries.get(href);
  if (runtime) event.respondWith(fromRuntime(request, href, runtime.revision));
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'GET_VERSION') event.ports[0]?.postMessage({ version: manifest.version });
});
