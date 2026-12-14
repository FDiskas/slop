import { describe, expect, test } from 'bun:test';
import { type BrowserTraits, ORT_FILES, ortVariant, ortWasmPaths } from '@/lib/detect/ort-assets';

const USER_AGENTS = {
  chrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  safari18:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
  safari26:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
};

const MODERN = 'ort-wasm-simd-threaded.asyncify';
const LEGACY = 'ort-wasm-simd-threaded';

const browser = (name: keyof typeof USER_AGENTS, hasWebGpu = false): BrowserTraits => ({
  userAgent: USER_AGENTS[name],
  hasWebGpu,
});

describe('ortVariant', () => {
  test.each([
    ['chrome', false, MODERN],
    ['firefox', false, MODERN],
    ['safari26', false, MODERN],
    ['safari18', true, MODERN],
    ['safari18', false, LEGACY],
  ] as const)('%s (WebGPU: %p) → %s', (name, hasWebGpu, variant) => {
    expect(ortVariant(browser(name, hasWebGpu))).toBe(variant);
  });

  test.each(Object.keys(USER_AGENTS) as (keyof typeof USER_AGENTS)[])('the build chosen for %s is shipped', (name) => {
    const files: readonly string[] = ORT_FILES;
    expect(files).toContain(`${ortVariant(browser(name))}.wasm`);
  });
});

describe('ortWasmPaths', () => {
  test('resolves under /ort/ relative to the app base', () => {
    expect(ortWasmPaths('https://example.com/app/', browser('chrome'), '').mjs).toBe(
      `https://example.com/app/ort/${MODERN}.mjs`
    );
  });

  test('keys both files by the runtime version', () => {
    expect(ortWasmPaths('https://example.com/', browser('chrome'), '1.31.0-dev+x')).toEqual({
      mjs: `https://example.com/ort/${MODERN}.mjs?v=1.31.0-dev%2Bx`,
      wasm: `https://example.com/ort/${MODERN}.wasm?v=1.31.0-dev%2Bx`,
    });
  });

  test('adds no query without a version', () => {
    expect(ortWasmPaths('https://example.com/', browser('firefox'), '').wasm).toBe(
      `https://example.com/ort/${MODERN}.wasm`
    );
  });
});
