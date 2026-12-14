/**
 * Development server: the app with hot reloading, plus the files the
 * production build emits next to it (worker, WebAssembly, icons, manifest,
 * robots.txt, llms.txt). The service worker is production-only.
 */
import path from 'node:path';
import { serve } from 'bun';
import index from './index.html';
import { generatedFiles, staticAssets } from './server/assets';

const workerEntry = path.join(import.meta.dir, 'workers/detector.worker.ts');

/** Bun's HTML bundler does not follow `new Worker(...)`, so the worker is bundled on each request. */
async function buildWorker(): Promise<Response> {
  const result = await Bun.build({ entrypoints: [workerEntry], target: 'browser', format: 'esm', sourcemap: 'inline' });
  if (!result.success) return new Response(result.logs.join('\n'), { status: 500 });
  return new Response(await result.outputs[0]!.text(), {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8' },
  });
}

const assetRoutes = Object.fromEntries(
  staticAssets().map((a) => [`/${a.path}`, () => new Response(Bun.file(a.source))])
);
const generatedRoutes = Object.fromEntries(
  generatedFiles(undefined).map((f) => [
    `/${f.path}`,
    () => new Response(f.body, { headers: { 'Content-Type': f.contentType } }),
  ])
);

const server = serve({
  port: Number(process.env.PORT ?? 3000),
  routes: {
    '/detector.worker.js': buildWorker,
    ...assetRoutes,
    ...generatedRoutes,
    // Everything else is the single-page app.
    '/*': index,
  },
  development: { hmr: true, console: true },
});

console.info(`🔍 Slop Detector dev server at ${server.url}`);
