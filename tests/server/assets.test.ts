import { describe, expect, test } from 'bun:test';
import { generatedFiles, staticAssets } from '@/server/assets';

describe('static assets', () => {
  test('every served file exists, and paths are unique and relative', async () => {
    const assets = staticAssets();
    expect(new Set(assets.map((a) => a.path)).size).toBe(assets.length);
    for (const asset of assets) {
      expect(asset.path.startsWith('/')).toBe(false);
      expect(await Bun.file(asset.source).exists()).toBe(true);
    }
  });

  test('ships the C2PA and ONNX Runtime WebAssembly', () => {
    const paths = staticAssets().map((a) => a.path);
    expect(paths).toContain('c2pa.wasm');
    expect(paths.filter((p) => p.startsWith('ort/'))).toHaveLength(4);
    expect(paths).toContain('icons/icon-512.png');
  });
});

describe('generated files', () => {
  test('a sitemap is written only when the site URL is known', () => {
    expect(generatedFiles(undefined).map((f) => f.path)).toEqual(['manifest.webmanifest', 'robots.txt', 'llms.txt']);
    expect(generatedFiles('https://a.com/').map((f) => f.path)).toContain('sitemap.xml');
  });

  test('the manifest is valid JSON with its own content type', () => {
    const manifest = generatedFiles(undefined).find((f) => f.path === 'manifest.webmanifest')!;
    expect(manifest.contentType).toBe('application/manifest+json');
    expect(JSON.parse(manifest.body).name).toBeTruthy();
  });
});
