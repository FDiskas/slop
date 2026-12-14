/**
 * Serves ./dist like production (same headers as nginx.conf, SPA fallback),
 * to try the PWA, service worker and offline mode locally:
 *
 *   bun run build && bun run preview
 */
import path from 'node:path';
import { isAppNavigation } from '../src/pwa/precache';
import { CACHE_IMMUTABLE, CACHE_REVALIDATE, isHashedAsset, SECURITY_HEADERS } from '../src/server/headers';

const dist = path.join(import.meta.dir, '..', 'dist');
const port = Number(process.env.PORT ?? 4173);

async function resolveFile(pathname: string) {
  const relative = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
  const file = Bun.file(path.join(dist, path.normalize(relative)));
  if (!path.join(dist, relative).startsWith(dist)) return undefined;
  if (await file.exists()) return { file, pathname: `/${relative}` };
  if (isAppNavigation(pathname)) return { file: Bun.file(path.join(dist, 'index.html')), pathname: '/index.html' };
  return undefined;
}

const server = Bun.serve({
  port,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    const resolved = await resolveFile(pathname);
    if (!resolved) return new Response('Not found', { status: 404, headers: SECURITY_HEADERS });
    const headers = new Headers(SECURITY_HEADERS);
    headers.set('Cache-Control', isHashedAsset(resolved.pathname) ? CACHE_IMMUTABLE : CACHE_REVALIDATE);
    if (resolved.pathname.endsWith('.webmanifest')) headers.set('Content-Type', 'application/manifest+json');
    return new Response(resolved.file, { headers });
  },
});

console.info(`Previewing dist/ at ${server.url}`);
