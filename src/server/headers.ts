/**
 * HTTP response headers for the production site. nginx.conf must send the
 * same values (tests/deploy.test.ts checks it); scripts/preview.ts uses them
 * directly.
 */

/** Hosts the browser downloads models from (Hugging Face Hub and its CDN / Xet storage). */
export const MODEL_HOSTS = ['https://huggingface.co', 'https://*.huggingface.co', 'https://*.hf.co'] as const;

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // 'wasm-unsafe-eval': compiling WebAssembly. blob:: ONNX Runtime's cached loader module.
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  // blob:: the C2PA SDK starts its worker from a blob URL; ONNX Runtime threads.
  "worker-src 'self' blob:",
  `connect-src 'self' blob: data: ${MODEL_HOSTS.join(' ')}`,
  "img-src 'self' blob: data:",
  // Radix UI and sonner set inline styles.
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  // Cross-origin isolation enables multi-threaded WebAssembly (SharedArrayBuffer).
  // "credentialless" still allows the CORS model downloads from Hugging Face.
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

export const CACHE_IMMUTABLE = 'public, max-age=31536000, immutable';
export const CACHE_REVALIDATE = 'no-cache';

/** Bundler output names carry a content hash (e.g. chunk-1a2b3c4d.js), so they can be cached forever. */
export function isHashedAsset(pathname: string): boolean {
  return /-[a-z0-9]{8}\.(js|css|svg|png|wasm|map)$/.test(pathname);
}
