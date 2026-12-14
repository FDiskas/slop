/**
 * The production container (Dockerfile + nginx) must serve the same headers
 * and caching rules as the code expects; nginx itself is not available in
 * tests, so its config is checked statically.
 */
import { describe, expect, test } from 'bun:test';
import path from 'node:path';
import { isHashedAsset, SECURITY_HEADERS } from '@/server/headers';

const root = path.join(import.meta.dir, '..');
const read = (file: string) => Bun.file(path.join(root, file)).text();

/** `add_header Name "value" always;` lines → { Name: value }. */
function addHeaders(conf: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [, name, value] of conf.matchAll(/^\s*add_header\s+([\w-]+)\s+"([^"]*)"\s+always;/gm)) {
    headers[name!] = value!;
  }
  return headers;
}

/** `location <match> { <body> }` blocks (they do not nest here); quoted matches may contain braces. */
const locations = (conf: string) =>
  [...conf.matchAll(/location\s+((?:"[^"]*"|[^{"])+)\{([^}]*)\}/g)].map((m) => ({ match: m[1]!.trim(), body: m[2]! }));

describe('nginx', () => {
  test('sends exactly the security headers defined in src/server/headers.ts', async () => {
    expect(addHeaders(await read('nginx-security-headers.conf'))).toEqual(SECURITY_HEADERS);
  });

  test('every location that sets headers also includes the security headers', async () => {
    const conf = await read('nginx.conf');
    for (const { match, body } of locations(conf)) {
      if (!body.includes('add_header')) continue;
      expect(`${match}: ${body.includes('include /etc/nginx/snippets/security-headers.conf;')}`).toBe(`${match}: true`);
    }
  });

  test('immutable caching applies to exactly the hashed bundle files', async () => {
    const conf = await read('nginx.conf');
    const hashed = locations(conf).find((l) => l.body.includes('immutable'))!;
    const pattern = new RegExp(hashed.match.replace(/^~\*\s*"?|"$/g, ''), 'i');
    for (const file of ['/chunk-0zr0v7pb.css', '/chunk-2at9rkqw.js', '/logo-a1b2c3d4.svg']) {
      expect(pattern.test(file)).toBe(true);
      expect(isHashedAsset(file)).toBe(true);
    }
    for (const file of [
      '/sw.js',
      '/index.html',
      '/detector.worker.js',
      '/c2pa.wasm',
      '/icons/icon-512.png',
      '/og-image.png',
    ]) {
      expect(pattern.test(file)).toBe(false);
      expect(isHashedAsset(file)).toBe(false);
    }
  });

  test('has a health check and an SPA fallback', async () => {
    const conf = await read('nginx.conf');
    expect(conf).toContain('location = /healthz');
    expect(conf).toContain('try_files $uri $uri/ /index.html;');
    expect(conf).toContain('listen 8080;');
  });
});

describe('Dockerfile', () => {
  test('installs both nginx files where nginx.conf expects them', async () => {
    const dockerfile = await read('Dockerfile');
    expect(dockerfile).toContain('COPY nginx.conf /etc/nginx/conf.d/default.conf');
    expect(dockerfile).toContain('COPY nginx-security-headers.conf /etc/nginx/snippets/security-headers.conf');
  });

  test('verifies before building, takes SITE_URL, exposes 8080 with a health check', async () => {
    const dockerfile = await read('Dockerfile');
    expect(dockerfile).toContain('RUN bun run verify && bun run build');
    expect(dockerfile).toContain('ARG SITE_URL');
    expect(dockerfile).toContain('EXPOSE 8080');
    expect(dockerfile).toContain('HEALTHCHECK');
    expect(dockerfile).toContain('/healthz');
  });

  test('the build context excludes local installs and output', async () => {
    const ignored = (await read('.dockerignore')).split('\n');
    for (const entry of ['node_modules', 'dist', '.git', '.env']) expect(ignored).toContain(entry);
  });

  test('the build context keeps the files these tests read (verify runs inside the image)', async () => {
    const ignored = (await read('.dockerignore')).split('\n').map((line) => line.trim());
    for (const file of ['Dockerfile', '.dockerignore', 'nginx.conf', 'nginx-security-headers.conf', 'package.json']) {
      expect(ignored).not.toContain(file);
    }
  });

  test('the verify script runs types, lint and tests', async () => {
    const pkg = JSON.parse(await read('package.json'));
    expect(pkg.scripts.verify).toBe('bun check && biome check . && bun test');
  });
});
