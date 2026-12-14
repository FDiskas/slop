/**
 * Test preload 1/2 (bunfig.toml): a DOM for component tests via happy-dom.
 *
 * happy-dom replaces every window global, including Blob, File, fetch and the
 * streams; Bun's native ones are put back so binary parsing (DecompressionStream,
 * Blob.stream) behaves as in browsers. DOM and event classes stay happy-dom's.
 */
// Before the DOM exists, so transformers.js picks its Node.js image backend (sharp),
// as in scripts/evaluate.ts; with a DOM present it would try to use <canvas>.
import '@huggingface/transformers';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

const NATIVE_GLOBALS = [
  'Blob',
  'File',
  'FormData',
  'Request',
  'Response',
  'Headers',
  'fetch',
  'URL',
  'URLSearchParams',
  'ReadableStream',
  'WritableStream',
  'TransformStream',
  'CompressionStream',
  'DecompressionStream',
  'TextEncoder',
  'TextDecoder',
  'AbortController',
  'AbortSignal',
  'crypto',
  'structuredClone',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'queueMicrotask',
] as const;

const natives = Object.fromEntries(
  NATIVE_GLOBALS.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
);
GlobalRegistrator.register({ url: 'https://app.test/' });
for (const [key, descriptor] of Object.entries(natives)) {
  if (descriptor) Object.defineProperty(globalThis, key, descriptor);
}

// React: run updates inside act() without warnings.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
