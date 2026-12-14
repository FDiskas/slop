/**
 * Pure helpers shared by the build (which writes the precache manifest into
 * sw.js) and the service worker (which acts on it). Kept free of browser APIs
 * so they can be unit tested.
 */

export interface PrecacheEntry {
  /** Path relative to the service-worker scope, e.g. "chunk-abc.js". */
  url: string;
  /** Content hash; a new value means the file changed. */
  revision: string;
}

export interface SwManifest {
  /** Hash of every revision: changes whenever any shipped file changes. */
  version: string;
  /** App shell: downloaded on install so the app opens offline. */
  shell: PrecacheEntry[];
  /** Large, rarely-changing assets: cached on first use (and by "Make available offline"). */
  runtime: PrecacheEntry[];
}

export type AssetKind = 'shell' | 'runtime' | 'skip';

export const CACHE_PREFIX = 'slop-detector';
export const RUNTIME_CACHE = `${CACHE_PREFIX}-runtime`;
export const shellCacheName = (version: string) => `${CACHE_PREFIX}-shell-${version}`;

/** Files the page needs only on demand. */
const RUNTIME_ASSETS = [/^c2pa\.wasm$/];
/**
 * Never precached:
 * - sw.js itself, source maps;
 * - SEO/crawler files and the social preview image;
 * - ONNX Runtime binaries (transformers.js keeps its own cache of them).
 */
const SKIPPED_ASSETS = [
  /^sw\.js$/,
  /\.map$/,
  /^(robots\.txt|sitemap\.xml|llms\.txt|og-image\.png)$/,
  /^ort\//,
  /^\.well-known\//,
];

export function classifyAsset(path: string): AssetKind {
  if (SKIPPED_ASSETS.some((re) => re.test(path))) return 'skip';
  if (RUNTIME_ASSETS.some((re) => re.test(path))) return 'runtime';
  return 'shell';
}

/** Short, stable hash of a list of strings (FNV-1a, 32-bit, hex). */
export function hashStrings(values: readonly string[]): string {
  let hash = 0x811c9dc5;
  for (const value of values) {
    for (let i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    hash ^= 0x1f; // separator, so ["ab","c"] ≠ ["a","bc"]
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function buildSwManifest(files: readonly PrecacheEntry[]): SwManifest {
  const sorted = [...files].sort((a, b) => a.url.localeCompare(b.url));
  const shell = sorted.filter((f) => classifyAsset(f.url) === 'shell');
  const runtime = sorted.filter((f) => classifyAsset(f.url) === 'runtime');
  const version = hashStrings([...shell, ...runtime].map((f) => `${f.url}@${f.revision}`));
  return { version, shell, runtime };
}

/** Cache key that changes with the file's content, so a new release never serves a stale copy. */
export function revisionedUrl(url: string, revision: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}__rev=${encodeURIComponent(revision)}`;
}

/** Shell caches left behind by older releases. */
export function obsoleteCaches(cacheNames: readonly string[], version: string): string[] {
  const current = shellCacheName(version);
  return cacheNames.filter((name) => name.startsWith(`${CACHE_PREFIX}-shell-`) && name !== current);
}

/** Runtime cache entries whose URL or revision is no longer part of the release. */
export function obsoleteRuntimeKeys(
  keys: readonly string[],
  runtime: readonly PrecacheEntry[],
  scope: string
): string[] {
  const wanted = new Set(runtime.map((e) => new URL(revisionedUrl(e.url, e.revision), scope).href));
  return keys.filter((key) => !wanted.has(key));
}

/**
 * Navigations the app shell should answer: the app itself, not real files
 * such as /llms.txt or /robots.txt opened directly in the browser.
 */
export function isAppNavigation(pathname: string): boolean {
  const last = pathname.split('/').pop() ?? '';
  return !last.includes('.') || last.endsWith('.html');
}
