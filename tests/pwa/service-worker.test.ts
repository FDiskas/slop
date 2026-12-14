/**
 * Runs the real service worker module against an in-memory CacheStorage and a
 * fake worker scope, dispatching install / activate / fetch like a browser.
 */
import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { RUNTIME_CACHE, type SwManifest, shellCacheName } from '@/pwa/precache';

const ORIGIN = 'https://app.test';
const SCOPE = `${ORIGIN}/`;

class FakeCache {
  readonly entries = new Map<string, Response>();
  async addAll(requests: Request[]) {
    for (const request of requests) this.entries.set(request.url, await fetch(request));
  }
  async put(key: string, response: Response) {
    this.entries.set(key, response);
  }
  async match(key: string | Request) {
    return this.entries.get(typeof key === 'string' ? key : key.url)?.clone();
  }
  async keys() {
    return [...this.entries.keys()].map((url) => new Request(url));
  }
  async delete(key: string) {
    return this.entries.delete(key);
  }
}

class FakeCacheStorage {
  readonly stores = new Map<string, FakeCache>();
  async open(name: string) {
    if (!this.stores.has(name)) this.stores.set(name, new FakeCache());
    return this.stores.get(name)!;
  }
  async keys() {
    return [...this.stores.keys()];
  }
  async delete(name: string) {
    return this.stores.delete(name);
  }
  async match(url: string, { cacheName }: { cacheName: string }) {
    return this.stores.get(cacheName)?.match(url);
  }
}

const manifest: SwManifest = {
  version: 'v2',
  shell: [
    { url: 'index.html', revision: 'i2' },
    { url: 'chunk-abc.js', revision: 'c2' },
  ],
  runtime: [{ url: 'c2pa.wasm', revision: 'w2' }],
};

type Handler = (event: unknown) => void;
const handlers: Record<string, Handler> = {};
const storage = new FakeCacheStorage();
const network = mock(async (input: Request | string) => {
  const url = typeof input === 'string' ? input : input.url;
  return new Response(`network:${new URL(url).pathname}`);
});
const skipWaiting = mock(async () => {});
const claim = mock(async () => {});
const saved = { self: globalThis.self, caches: (globalThis as { caches?: unknown }).caches, fetch: globalThis.fetch };

/** Dispatches an extendable event and waits for its work. */
async function dispatch(type: string, extra: Record<string, unknown> = {}) {
  const pending: Promise<unknown>[] = [];
  let response: Promise<Response> | undefined;
  handlers[type]!({
    ...extra,
    waitUntil: (p: Promise<unknown>) => pending.push(p),
    respondWith: (p: Promise<Response>) => {
      response = p;
    },
  });
  await Promise.all(pending);
  return response;
}

const get = (path: string, mode: RequestMode = 'same-origin') => {
  const request = new Request(new URL(path, ORIGIN));
  // Request.mode cannot be set to "navigate" by constructing a Request.
  return dispatch('fetch', { request: Object.defineProperty(request, 'mode', { value: mode }) });
};

beforeAll(async () => {
  Object.assign(globalThis, { __SW_MANIFEST__: manifest, caches: storage, fetch: network });
  Object.defineProperty(globalThis, 'self', {
    configurable: true,
    value: {
      registration: { scope: SCOPE },
      location: new URL(SCOPE),
      clients: { claim },
      skipWaiting,
      addEventListener: (type: string, fn: Handler) => {
        handlers[type] = fn;
      },
    },
  });
  // Leftovers of the previous release.
  (await storage.open(shellCacheName('v1'))).entries.set(`${SCOPE}index.html`, new Response('old'));
  const runtime = await storage.open(RUNTIME_CACHE);
  runtime.entries.set(`${SCOPE}c2pa.wasm?__rev=w1`, new Response('old wasm'));
  await import('@/pwa/service-worker');
});

afterAll(() => {
  Object.defineProperty(globalThis, 'self', { configurable: true, value: saved.self });
  Object.assign(globalThis, { caches: saved.caches, fetch: saved.fetch });
});

describe('service worker lifecycle', () => {
  test('install precaches the shell, bypassing the HTTP cache, and skips waiting', async () => {
    await dispatch('install');
    const shell = storage.stores.get(shellCacheName('v2'))!;
    expect([...shell.entries.keys()]).toEqual([`${SCOPE}index.html`, `${SCOPE}chunk-abc.js`]);
    expect((network.mock.calls[0]![0] as Request).cache).toBe('reload');
    expect(skipWaiting).toHaveBeenCalled();
  });

  test('activate removes the previous release and claims open pages', async () => {
    await dispatch('activate');
    expect(storage.stores.has(shellCacheName('v1'))).toBe(false);
    expect([...storage.stores.get(RUNTIME_CACHE)!.entries.keys()]).toEqual([]);
    expect(claim).toHaveBeenCalled();
  });
});

describe('fetch', () => {
  test('app navigations are answered with the cached index.html', async () => {
    network.mockClear();
    const response = await get('/some/route', 'navigate');
    expect(await response!.text()).toBe('network:/index.html'); // body stored at install time
    expect(network).not.toHaveBeenCalled();
  });

  test('navigations to real files (llms.txt) go to the network', async () => {
    expect(await get('/llms.txt', 'navigate')).toBeUndefined();
  });

  test('shell files are served from cache', async () => {
    network.mockClear();
    expect(await (await get('/chunk-abc.js'))!.text()).toBe('network:/chunk-abc.js');
    expect(network).not.toHaveBeenCalled();
  });

  test('runtime assets are cached on first use under their revision', async () => {
    network.mockClear();
    await get('/c2pa.wasm');
    await get('/c2pa.wasm');
    expect(network).toHaveBeenCalledTimes(1);
    expect(storage.stores.get(RUNTIME_CACHE)!.entries.has(`${SCOPE}c2pa.wasm?__rev=w2`)).toBe(true);
  });

  test('cross-origin, non-GET and unknown requests are left to the browser', async () => {
    const crossOrigin = new Request('https://huggingface.co/model.onnx');
    expect(await dispatch('fetch', { request: crossOrigin })).toBeUndefined();
    const post = new Request(`${SCOPE}index.html`, { method: 'POST' });
    expect(await dispatch('fetch', { request: post })).toBeUndefined();
    expect(await get('/unknown.js')).toBeUndefined();
  });

  test('reports its version to the page', async () => {
    const postMessage = mock();
    handlers.message!({ data: { type: 'GET_VERSION' }, ports: [{ postMessage }] });
    expect(postMessage).toHaveBeenCalledWith({ version: 'v2' });
  });
});
