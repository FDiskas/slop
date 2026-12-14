import { describe, expect, test } from 'bun:test';
import path from 'node:path';
import { FAQ, FEATURES, SITE } from '@/content/site';
import {
  ASSETS,
  buildHeadTags,
  buildJsonLd,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemap,
  buildWebManifest,
  escapeHtml,
  injectIntoHtml,
  inlineJson,
  normalizeSiteUrl,
} from '@/seo/seo';
import { PUBLIC_DIR } from '@/server/assets';

const SITE_URL = 'https://slop.example.com/';

describe('escaping', () => {
  test('escapeHtml escapes markup and both quote styles', () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;'
    );
  });

  test('inlineJson cannot close the script tag', () => {
    const json = inlineJson({ text: '</script><script>alert(1)</script>' });
    expect(json).not.toContain('</script>');
    expect(JSON.parse(json).text).toBe('</script><script>alert(1)</script>');
  });
});

describe('normalizeSiteUrl', () => {
  test.each([
    [undefined, undefined],
    ['', undefined],
    ['   ', undefined],
    ['https://a.com', 'https://a.com/'],
    [' https://a.com/app?x=1#top ', 'https://a.com/app/'],
    ['https://a.com/app/', 'https://a.com/app/'],
  ])('%p → %p', (raw, expected) => {
    expect(normalizeSiteUrl(raw)).toBe(expected);
  });

  test('rejects an invalid URL loudly', () => {
    expect(() => normalizeSiteUrl('not a url')).toThrow();
  });
});

describe('structured data', () => {
  const graph = buildJsonLd(SITE_URL)['@graph'];
  const byType = (type: string) => graph.find((node) => node['@type'] === type) as Record<string, unknown>;

  test('describes the site, the free web app and the FAQ', () => {
    expect(graph.map((node) => node['@type'])).toEqual(['WebSite', 'WebApplication', 'FAQPage']);
    expect(byType('WebApplication')).toMatchObject({
      url: SITE_URL,
      isAccessibleForFree: true,
      offers: { price: '0' },
      image: `${SITE_URL}${ASSETS.ogImage}`,
    });
    expect((byType('WebApplication').featureList as string[]).length).toBe(FEATURES.length);
  });

  test('every FAQ entry becomes a Question with an Answer', () => {
    const questions = byType('FAQPage').mainEntity as { name: string; acceptedAnswer: { text: string } }[];
    expect(questions.map((q) => q.name)).toEqual(FAQ.map((f) => f.question));
    expect(questions.every((q) => q.acceptedAnswer.text.length > 20)).toBe(true);
  });

  test('falls back to relative URLs without a site URL', () => {
    const app = buildJsonLd(undefined)['@graph'][1] as { url: string; image: string };
    expect(app).toMatchObject({ url: '/', image: `/${ASSETS.ogImage}` });
  });
});

describe('head tags', () => {
  test('canonical and og:url only with a site URL', () => {
    expect(buildHeadTags(SITE_URL)).toContain(`<link rel="canonical" href="${SITE_URL}" />`);
    expect(buildHeadTags(SITE_URL)).toContain(`<meta property="og:url" content="${SITE_URL}" />`);
    expect(buildHeadTags(undefined)).not.toContain('canonical');
    expect(buildHeadTags(undefined)).not.toContain('og:url');
  });

  test('social previews use an absolute image URL when possible', () => {
    expect(buildHeadTags(SITE_URL)).toContain(`<meta property="og:image" content="${SITE_URL}og-image.png" />`);
    expect(buildHeadTags(SITE_URL)).toContain('<meta name="twitter:card" content="summary_large_image" />');
  });

  test('links the manifest, icons and the LLM summary', () => {
    const head = buildHeadTags(undefined);
    for (const href of [ASSETS.manifest, ASSETS.iconSvg, ASSETS.appleTouch, ASSETS.llms]) {
      expect(head).toContain(`href="${href}"`);
    }
    expect(head).toContain('<script type="application/ld+json">');
  });
});

describe('injectIntoHtml', () => {
  const html = '<html><head><title>t</title></head><body><div id="root"></div></body></html>';

  test('adds head tags and prerendered markup', () => {
    const out = injectIntoHtml(html, { head: '<meta name="x" />', appHtml: '<main>hi</main>' });
    expect(out).toContain('<meta name="x" />\n  </head>');
    expect(out).toContain('<div id="root"><main>hi</main></div>');
  });

  test('fails when the template changed shape', () => {
    expect(() => injectIntoHtml('<div id="root"></div>', { head: '', appHtml: '' })).toThrow('</head>');
    expect(() => injectIntoHtml('<head></head><div id="root">x</div>', { head: '', appHtml: '' })).toThrow('root');
  });
});

describe('crawler files', () => {
  test('robots.txt welcomes AI crawlers and points at the sitemap', () => {
    const robots = buildRobotsTxt(SITE_URL);
    for (const bot of ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) {
      expect(robots).toContain(`User-agent: ${bot}\nAllow: /`);
    }
    expect(robots).toContain(`Sitemap: ${SITE_URL}sitemap.xml`);
    expect(robots).not.toContain('Disallow');
    expect(buildRobotsTxt(undefined)).not.toContain('Sitemap');
  });

  test('sitemap lists the site with the build date', () => {
    const xml = buildSitemap(SITE_URL, new Date('2026-03-04T12:00:00Z'));
    expect(xml).toContain(`<loc>${SITE_URL}</loc>`);
    expect(xml).toContain('<lastmod>2026-03-04</lastmod>');
  });

  test('llms.txt follows the llmstxt.org shape', () => {
    const md = buildLlmsTxt(SITE_URL);
    expect(md.startsWith(`# ${SITE.name}\n\n> ${SITE.description}`)).toBe(true);
    for (const heading of ['## How it works', '## Features', '## FAQ', '## Links']) expect(md).toContain(heading);
    expect(md).toContain(`(${SITE_URL}manifest.webmanifest)`);
  });
});

describe('web app manifest', () => {
  const manifest = buildWebManifest();

  test('is installable: name, start URL, standalone display, 192 and 512 icons', () => {
    expect(manifest).toMatchObject({ name: SITE.name, start_url: './', display: 'standalone' });
    const sizes = manifest.icons.map((i) => i.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
    expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  });

  test('every referenced asset exists in public/', async () => {
    const paths = [...manifest.icons.map((i) => i.src), ASSETS.appleTouch, ASSETS.ogImage];
    for (const file of paths) expect(await Bun.file(path.join(PUBLIC_DIR, file)).exists()).toBe(true);
  });

  test('handles image files opened with the installed app', () => {
    expect(Object.keys(manifest.file_handlers[0]!.accept)).toEqual(['image/*']);
  });
});

test('the static <head> in index.html matches the site copy', async () => {
  const html = await Bun.file(path.join(import.meta.dir, '../../src/index.html')).text();
  expect(html).toContain(`<title>${SITE.title}</title>`);
  expect(html.replace(/\s+/g, ' ')).toContain(`content="${SITE.description}"`);
  expect(html).toContain(`<meta name="theme-color" content="${SITE.themeColor}" />`);
});
