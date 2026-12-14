/**
 * ONNX Runtime Web binaries are self-hosted under /ort/ (copied by build.ts,
 * served by the dev server) instead of loaded from a CDN: no third-party code,
 * a stricter CSP, and the app keeps working where the CDN is blocked.
 */
export const ORT_DIR = 'ort/';

/** JSPI/asyncify build, used by every modern browser. */
const MODERN = 'ort-wasm-simd-threaded.asyncify';
/** Plain build for Safari < 26 without WebGPU (no asyncify support). */
const LEGACY = 'ort-wasm-simd-threaded';

export const ORT_FILES = [`${MODERN}.mjs`, `${MODERN}.wasm`, `${LEGACY}.mjs`, `${LEGACY}.wasm`] as const;

/** What the ONNX Runtime build choice depends on. */
export interface BrowserTraits {
  userAgent: string;
  hasWebGpu: boolean;
}

/** First Safari version with the JSPI/asyncify support the modern build needs. */
const FIRST_MODERN_SAFARI = 26;

/** Mirrors transformers.js' own choice of ONNX Runtime build. */
export function ortVariant({ userAgent, hasWebGpu }: BrowserTraits): string {
  const safari = /Version\/(\d+)[\d.]*.*Safari/.exec(userAgent);
  const isChromium = /Chrome|Chromium|Edg\//.test(userAgent);
  const legacySafari = !isChromium && safari != null && Number(safari[1]) < FIRST_MODERN_SAFARI;
  return legacySafari && !hasWebGpu ? LEGACY : MODERN;
}

/**
 * Absolute URLs of the ONNX Runtime build for this browser. transformers.js
 * caches these files by URL and never revalidates them, so the runtime version
 * is part of the URL: an upgrade can never pair a stale cached .wasm with new glue code.
 */
export function ortWasmPaths(base: string, browser: BrowserTraits, version: string) {
  const name = ortVariant(browser);
  const url = (file: string) => {
    const href = new URL(`${ORT_DIR}${file}`, base);
    if (version) href.searchParams.set('v', version);
    return href.href;
  };
  return { mjs: url(`${name}.mjs`), wasm: url(`${name}.wasm`) };
}
