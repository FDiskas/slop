import { describe, expect, test } from 'bun:test';
import { ORT_FILES, ortVariant, ortWasmPaths } from '@/lib/detect/ort-assets';

const UA = {
  chrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  safari18:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
  safari26:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
};

describe('ONNX Runtime build selection', () => {
  test.each([
    ['chrome', false, 'ort-wasm-simd-threaded.asyncify'],
    ['firefox', false, 'ort-wasm-simd-threaded.asyncify'],
    ['safari26', false, 'ort-wasm-simd-threaded.asyncify'],
    ['safari18', true, 'ort-wasm-simd-threaded.asyncify'],
    ['safari18', false, 'ort-wasm-simd-threaded'],
  ] as const)('%s (WebGPU: %p) → %s', (browser, webgpu, variant) => {
    expect(ortVariant(UA[browser], webgpu)).toBe(variant);
  });

  test('paths resolve under /ort/ relative to the app base, keyed by runtime version', () => {
    expect(ortWasmPaths('https://example.com/app/', UA.chrome, false, '1.31.0-dev+x')).toEqual({
      mjs: 'https://example.com/app/ort/ort-wasm-simd-threaded.asyncify.mjs?v=1.31.0-dev%2Bx',
      wasm: 'https://example.com/app/ort/ort-wasm-simd-threaded.asyncify.wasm?v=1.31.0-dev%2Bx',
    });
  });

  test('no version, no query', () => {
    expect(ortWasmPaths('https://example.com/', UA.firefox, false, '').wasm).toBe(
      'https://example.com/ort/ort-wasm-simd-threaded.asyncify.wasm'
    );
  });

  test('every variant is shipped', () => {
    for (const ua of Object.values(UA)) {
      for (const webgpu of [true, false]) {
        const name = ortVariant(ua, webgpu);
        const files: readonly string[] = ORT_FILES;
        expect(files).toContain(`${name}.mjs`);
        expect(files).toContain(`${name}.wasm`);
      }
    }
  });
});
