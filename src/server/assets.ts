/**
 * The static files the app needs besides the bundled HTML/JS/CSS, and the
 * generated SEO/PWA documents. Shared by the dev server (src/index.ts) and the
 * production build (build.ts) so both serve exactly the same paths.
 */
import path from 'node:path';
import { C2PA_WASM_PATH } from '../lib/detect/c2pa';
import { ORT_DIR, ORT_FILES } from '../lib/detect/ort-assets';
import { ASSETS, buildLlmsTxt, buildRobotsTxt, buildSitemap, buildWebManifest } from '../seo/seo';

const ROOT = path.join(import.meta.dir, '..', '..');
export const PUBLIC_DIR = path.join(ROOT, 'public');

export interface StaticAsset {
  /** Served path, relative to the site root (no leading slash). */
  path: string;
  /** Absolute path on disk. */
  source: string;
}

export interface GeneratedFile {
  path: string;
  contentType: string;
  body: string;
}

export function staticAssets(): StaticAsset[] {
  const publicFiles = [...new Bun.Glob('**/*').scanSync({ cwd: PUBLIC_DIR, dot: false })].map((file) => ({
    path: file.split(path.sep).join('/'),
    source: path.join(PUBLIC_DIR, file),
  }));
  const ortDist = path.dirname(Bun.resolveSync('onnxruntime-web/package.json', ROOT));
  return [
    ...publicFiles,
    { path: C2PA_WASM_PATH, source: Bun.resolveSync('@contentauth/c2pa-web/resources/c2pa.wasm', ROOT) },
    ...ORT_FILES.map((file) => ({ path: `${ORT_DIR}${file}`, source: path.join(ortDist, 'dist', file) })),
  ];
}

export function generatedFiles(siteUrl: string | undefined, buildDate = new Date()): GeneratedFile[] {
  const files: GeneratedFile[] = [
    {
      path: ASSETS.manifest,
      contentType: 'application/manifest+json',
      body: `${JSON.stringify(buildWebManifest(), null, 2)}\n`,
    },
    { path: 'robots.txt', contentType: 'text/plain; charset=utf-8', body: buildRobotsTxt(siteUrl) },
    { path: ASSETS.llms, contentType: 'text/markdown; charset=utf-8', body: buildLlmsTxt(siteUrl) },
  ];
  if (siteUrl) {
    files.push({ path: 'sitemap.xml', contentType: 'application/xml', body: buildSitemap(siteUrl, buildDate) });
  }
  return files;
}
