import { FAQ, FEATURES, SITE, STEPS } from '../content/site';

/** Paths of the static assets referenced from the head and manifest (see public/). */
export const ASSETS = {
  ogImage: 'og-image.png',
  ogImageAlt: `${SITE.name} logo: a magnifying glass over a sparkle`,
  iconSvg: 'icons/icon.svg',
  icon192: 'icons/icon-192.png',
  icon512: 'icons/icon-512.png',
  maskable512: 'icons/maskable-512.png',
  appleTouch: 'icons/apple-touch-icon.png',
  manifest: 'manifest.webmanifest',
  llms: 'llms.txt',
} as const;

const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-User',
  'PerplexityBot',
  'Google-Extended',
  'Applebot-Extended',
];

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** JSON for an inline <script>: `<` is escaped so the payload can never close the tag. */
export function inlineJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/** Normalises a site URL to `https://host/path/` (trailing slash), or undefined. */
export function normalizeSiteUrl(raw: string | undefined): string | undefined {
  if (!raw?.trim()) return undefined;
  const url = new URL(raw.trim());
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  url.search = '';
  url.hash = '';
  return url.href;
}

const absolute = (siteUrl: string | undefined, path: string) => (siteUrl ? new URL(path, siteUrl).href : `/${path}`);

export function buildJsonLd(siteUrl: string | undefined) {
  const url = siteUrl ?? '/';
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${url}#website`,
        url,
        name: SITE.name,
        description: SITE.description,
        inLanguage: SITE.locale,
      },
      {
        '@type': 'WebApplication',
        '@id': `${url}#app`,
        name: SITE.name,
        url,
        description: SITE.description,
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Any (modern web browser)',
        browserRequirements: 'Requires JavaScript, WebAssembly and Web Workers',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        featureList: FEATURES.map((f) => `${f.title}: ${f.description}`),
        image: absolute(siteUrl, ASSETS.ogImage),
        keywords: SITE.keywords.join(', '),
      },
      {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        mainEntity: FAQ.map((f) => ({
          '@type': 'Question',
          name: f.question,
          acceptedAnswer: { '@type': 'Answer', text: f.answer },
        })),
      },
    ],
  };
}

/** Tags added to <head> at build time (the static ones live in src/index.html). */
export function buildHeadTags(siteUrl: string | undefined): string {
  const ogImage = absolute(siteUrl, ASSETS.ogImage);
  const tags = [
    `<meta name="robots" content="index, follow, max-image-preview:large" />`,
    `<meta name="keywords" content="${escapeHtml(SITE.keywords.join(', '))}" />`,
    siteUrl && `<link rel="canonical" href="${escapeHtml(siteUrl)}" />`,
    `<link rel="icon" type="image/svg+xml" href="${ASSETS.iconSvg}" />`,
    `<link rel="icon" type="image/png" sizes="192x192" href="${ASSETS.icon192}" />`,
    `<link rel="manifest" href="${ASSETS.manifest}" />`,
    `<link rel="apple-touch-icon" href="${ASSETS.appleTouch}" />`,
    `<link rel="alternate" type="text/markdown" href="${ASSETS.llms}" title="LLM-friendly summary" />`,
    `<meta name="apple-mobile-web-app-capable" content="yes" />`,
    `<meta name="mobile-web-app-capable" content="yes" />`,
    `<meta name="apple-mobile-web-app-title" content="${escapeHtml(SITE.shortName)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${escapeHtml(SITE.name)}" />`,
    `<meta property="og:title" content="${escapeHtml(SITE.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(SITE.description)}" />`,
    siteUrl && `<meta property="og:url" content="${escapeHtml(siteUrl)}" />`,
    `<meta property="og:image" content="${escapeHtml(ogImage)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${escapeHtml(ASSETS.ogImageAlt)}" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(SITE.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(SITE.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(ogImage)}" />`,
    `<script type="application/ld+json">${inlineJson(buildJsonLd(siteUrl))}</script>`,
  ];
  return tags.filter(Boolean).join('\n    ');
}

/** Inserts head tags before </head> and the prerendered app into #root. */
export function injectIntoHtml(html: string, { head, appHtml }: { head: string; appHtml: string }): string {
  if (!html.includes('</head>')) throw new Error('index.html has no </head>');
  const root = /<div id="root">\s*<\/div>/;
  if (!root.test(html)) throw new Error('index.html has no empty <div id="root"></div>');
  return html.replace('</head>', `    ${head}\n  </head>`).replace(root, `<div id="root">${appHtml}</div>`);
}

export function buildRobotsTxt(siteUrl: string | undefined): string {
  const lines = [
    '# Everyone, including AI assistants and search crawlers, is welcome.',
    'User-agent: *',
    'Allow: /',
    '',
    ...AI_CRAWLERS.flatMap((bot) => [`User-agent: ${bot}`, 'Allow: /', '']),
  ];
  if (siteUrl) lines.push(`Sitemap: ${new URL('sitemap.xml', siteUrl).href}`);
  return `${lines.join('\n').trimEnd()}\n`;
}

export function buildSitemap(siteUrl: string, lastModified: Date): string {
  const date = lastModified.toISOString().slice(0, 10);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${escapeHtml(siteUrl)}</loc>
    <lastmod>${date}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`;
}

/** https://llmstxt.org: a Markdown summary written for language models and AI assistants. */
export function buildLlmsTxt(siteUrl: string | undefined): string {
  const link = (path: string) => absolute(siteUrl, path);
  return `# ${SITE.name}

> ${SITE.description}

${SITE.name} is a free web app that estimates whether an image was made by generative AI. All analysis runs locally in the visitor's browser (WebAssembly + Web Workers); images are never uploaded. It works offline once installed.

## How it works

${STEPS.map((s, i) => `${i + 1}. **${s.title}**: ${s.description}`).join('\n')}

## Features

${FEATURES.map((f) => `- **${f.title}**: ${f.description}`).join('\n')}

## Verdicts

- **AI-generated**: metadata or signed Content Credentials declare generative AI.
- **Contains AI-generated content**: metadata declares AI editing or compositing.
- **Verified camera capture**: a validly signed C2PA camera manifest, and the detectors agree.
- **Likely / Possibly AI-generated, Inconclusive, Likely authentic**: score bands from the neural detectors when no provenance is present.

## FAQ

${FAQ.map((f) => `### ${f.question}\n\n${f.answer}`).join('\n\n')}

## Links

- [Web app](${link('')}): drop an image to check it
- [Web app manifest](${link(ASSETS.manifest)})
`;
}

export interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

export function buildWebManifest() {
  const icons: ManifestIcon[] = [
    { src: ASSETS.iconSvg, sizes: 'any', type: 'image/svg+xml' },
    { src: ASSETS.icon192, sizes: '192x192', type: 'image/png' },
    { src: ASSETS.icon512, sizes: '512x512', type: 'image/png' },
    { src: ASSETS.maskable512, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ];
  return {
    id: './',
    name: SITE.name,
    short_name: SITE.shortName,
    description: SITE.description,
    lang: SITE.locale,
    start_url: './',
    scope: './',
    display: 'standalone',
    display_override: ['window-controls-overlay', 'standalone'],
    orientation: 'any',
    background_color: SITE.backgroundColor,
    theme_color: SITE.themeColor,
    categories: ['photo', 'utilities', 'security'],
    icons,
    // Desktop PWAs can be the "Open with…" handler for images (consumed via window.launchQueue).
    file_handlers: [
      {
        action: './',
        accept: { 'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.heic', '.heif'] },
      },
    ],
    launch_handler: { client_mode: 'focus-existing' },
  };
}
