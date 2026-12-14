/**
 * Production build: a fully static, offline-capable site in ./dist.
 *
 *   SITE_URL=https://example.com bun run build
 *
 * 1. Bundle the app (HTML + JS + CSS) and the detector Web Worker.
 * 2. Copy static assets (icons, C2PA + ONNX Runtime WebAssembly).
 * 3. Prerender the landing page into index.html and add SEO/social tags + JSON-LD.
 * 4. Write manifest.webmanifest, robots.txt, llms.txt and sitemap.xml.
 * 5. Generate sw.js with a content-hashed precache manifest, so every release
 *    gets a new service worker and open tabs update themselves.
 *
 * SITE_URL is optional; without it canonical/og:url and the sitemap are omitted.
 */
import { createHash } from 'node:crypto';
import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import tailwind from 'bun-plugin-tailwind';
import { prerenderApp } from './src/prerender';
import { buildSwManifest, type PrecacheEntry } from './src/pwa/precache';
import { buildHeadTags, injectIntoHtml, normalizeSiteUrl } from './src/seo/seo';
import { generatedFiles, staticAssets } from './src/server/assets';

const outdir = path.join(import.meta.dir, 'dist');
const siteUrl = normalizeSiteUrl(process.env.SITE_URL);
const define = { 'process.env.NODE_ENV': JSON.stringify('production') };

function assertSuccess(result: Bun.BuildOutput, label: string) {
  if (result.success) return;
  console.error(`${label} build failed`, result.logs);
  process.exit(1);
}

async function bundleApp() {
  const result = await Bun.build({
    entrypoints: ['src/index.html'],
    outdir,
    plugins: [tailwind],
    minify: true,
    target: 'browser',
    sourcemap: 'linked',
    define,
  });
  assertSuccess(result, 'App');
}

async function bundleWorker() {
  // Bun's HTML bundler does not follow `new Worker(...)`; the worker is its own entry (see lib/detect/client.ts).
  const result = await Bun.build({
    entrypoints: ['src/workers/detector.worker.ts'],
    outdir,
    naming: 'detector.worker.js',
    minify: true,
    target: 'browser',
    format: 'esm',
    sourcemap: 'linked',
    define,
  });
  assertSuccess(result, 'Worker');
}

async function copyStaticAssets() {
  for (const asset of staticAssets()) {
    const target = path.join(outdir, asset.path);
    await mkdir(path.dirname(target), { recursive: true });
    await cp(asset.source, target);
  }
}

async function writeIndexHtml() {
  const file = path.join(outdir, 'index.html');
  const html = injectIntoHtml(await Bun.file(file).text(), { head: buildHeadTags(siteUrl), appHtml: prerenderApp() });
  await Bun.write(file, html);
}

async function writeGeneratedFiles() {
  for (const generated of generatedFiles(siteUrl)) await Bun.write(path.join(outdir, generated.path), generated.body);
}

async function listRevisions(): Promise<PrecacheEntry[]> {
  const entries: PrecacheEntry[] = [];
  for (const file of new Bun.Glob('**/*').scanSync({ cwd: outdir })) {
    const url = file.split(path.sep).join('/');
    const bytes = await Bun.file(path.join(outdir, file)).bytes();
    entries.push({ url, revision: createHash('sha256').update(bytes).digest('hex').slice(0, 16) });
  }
  return entries;
}

async function bundleServiceWorker() {
  const manifest = buildSwManifest(await listRevisions());
  const result = await Bun.build({
    entrypoints: ['src/pwa/service-worker.ts'],
    outdir,
    naming: 'sw.js',
    minify: true,
    target: 'browser',
    format: 'esm',
    define: { ...define, __SW_MANIFEST__: JSON.stringify(manifest) },
  });
  assertSuccess(result, 'Service worker');
  return manifest;
}

await rm(outdir, { recursive: true, force: true });
await bundleApp();
await bundleWorker();
await copyStaticAssets();
await writeIndexHtml();
await writeGeneratedFiles();
const manifest = await bundleServiceWorker();

const shellBytes = manifest.shell.reduce((sum, e) => sum + Bun.file(path.join(outdir, e.url)).size, 0);
console.info(`Built dist/ for ${siteUrl ?? '(no SITE_URL: canonical URL and sitemap omitted)'}`);
console.info(
  `Release ${manifest.version}: ${manifest.shell.length} shell files precached (${(shellBytes / 1024).toFixed(0)} KB), ${manifest.runtime.length} cached on demand`
);
