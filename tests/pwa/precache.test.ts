import { describe, expect, test } from 'bun:test';
import {
  buildSwManifest,
  classifyAsset,
  hashStrings,
  isAppNavigation,
  obsoleteCaches,
  obsoleteRuntimeKeys,
  RUNTIME_CACHE,
  revisionedUrl,
  shellCacheName,
} from '@/pwa/precache';

describe('classifyAsset', () => {
  test.each([
    ['index.html', 'shell'],
    ['chunk-abc123.js', 'shell'],
    ['detector.worker.js', 'shell'],
    ['manifest.webmanifest', 'shell'],
    ['icons/icon-192.png', 'shell'],
    ['c2pa.wasm', 'runtime'],
    ['sw.js', 'skip'],
    ['chunk-abc123.js.map', 'skip'],
    ['robots.txt', 'skip'],
    ['sitemap.xml', 'skip'],
    ['llms.txt', 'skip'],
    ['og-image.png', 'skip'],
    ['ort/ort-wasm-simd-threaded.wasm', 'skip'],
    ['.well-known/security.txt', 'skip'],
  ])('%s → %s', (path, kind) => {
    expect(classifyAsset(path)).toBe(kind as ReturnType<typeof classifyAsset>);
  });
});

describe('hashStrings', () => {
  test('is stable, 8 hex chars, and sensitive to boundaries', () => {
    expect(hashStrings(['a', 'b'])).toBe(hashStrings(['a', 'b']));
    expect(hashStrings(['a', 'b'])).toMatch(/^[0-9a-f]{8}$/);
    expect(hashStrings(['ab', 'c'])).not.toBe(hashStrings(['a', 'bc']));
    expect(hashStrings([])).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('buildSwManifest', () => {
  const files = [
    { url: 'index.html', revision: '1' },
    { url: 'c2pa.wasm', revision: '2' },
    { url: 'chunk-b.js', revision: '3' },
    { url: 'sw.js', revision: '4' },
    { url: 'chunk-b.js.map', revision: '5' },
  ];

  test('sorts and splits files into shell and runtime', () => {
    const manifest = buildSwManifest(files);
    expect(manifest.shell.map((f) => f.url)).toEqual(['chunk-b.js', 'index.html']);
    expect(manifest.runtime.map((f) => f.url)).toEqual(['c2pa.wasm']);
  });

  test('the version changes with any cached file, but not with skipped ones', () => {
    const base = buildSwManifest(files).version;
    expect(buildSwManifest([...files].reverse()).version).toBe(base);
    const changed = files.map((f) => (f.url === 'index.html' ? { ...f, revision: '9' } : f));
    expect(buildSwManifest(changed).version).not.toBe(base);
    const mapOnly = files.map((f) => (f.url === 'chunk-b.js.map' ? { ...f, revision: '9' } : f));
    expect(buildSwManifest(mapOnly).version).toBe(base);
  });
});

describe('cache housekeeping', () => {
  test('revisioned URLs append the revision as a query parameter', () => {
    expect(revisionedUrl('c2pa.wasm', 'a b')).toBe('c2pa.wasm?__rev=a%20b');
    expect(revisionedUrl('x.js?v=1', 'r')).toBe('x.js?v=1&__rev=r');
  });

  test('old shell caches are removed, other caches are kept', () => {
    const names = [shellCacheName('old'), shellCacheName('new'), RUNTIME_CACHE, 'transformers-cache'];
    expect(obsoleteCaches(names, 'new')).toEqual([shellCacheName('old')]);
  });

  test('runtime entries of an older revision are removed', () => {
    const scope = 'https://example.com/';
    const keys = ['https://example.com/c2pa.wasm?__rev=old', 'https://example.com/c2pa.wasm?__rev=new'];
    expect(obsoleteRuntimeKeys(keys, [{ url: 'c2pa.wasm', revision: 'new' }], scope)).toEqual([keys[0]!]);
  });
});

describe('isAppNavigation', () => {
  test.each([
    ['/', true],
    ['/app', true],
    ['/index.html', true],
    ['/llms.txt', false],
    ['/robots.txt', false],
    ['/icons/icon.svg', false],
  ])('%s → %p', (path, expected) => {
    expect(isAppNavigation(path)).toBe(expected);
  });
});
