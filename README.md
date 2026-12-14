# Slop Detector

A web app that checks whether a picture is AI-generated. All analysis runs in the browser: the image is never uploaded. The only network requests download the detector models and the ONNX Runtime WebAssembly files once; the browser caches them after that.

## How it decides

The app combines four kinds of evidence, from most to least reliable.

| Layer                          | What it checks                                                                                                                                                                                                                                                                                                                                                                            | Where                                                                                                                                    |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Content Credentials (C2PA)** | Signed manifests written by ChatGPT/DALL·E, Adobe Firefly, Google, Microsoft, Meta, and C2PA cameras (Leica, Sony, Nikon…). It reads the `digitalSourceType` of each recorded action, the claim generator, the signer, any AI-generated ingredients, and whether the signature validates.                                                                                                 | [`c2pa.ts`](src/lib/detect/c2pa.ts), [`c2pa-summary.ts`](src/lib/detect/c2pa-summary.ts), using the official `c2pa-rs` WebAssembly build |
| **Metadata forensics**         | IPTC Digital Source Type (`trainedAlgorithmicMedia`, `compositeWithTrainedAlgorithmicMedia`…), IPTC 2025 `AISystemUsed`/`AIPromptInformation`, Chinese AIGC labels (GB 45438-2025), prompts and settings embedded by Stable Diffusion WebUI/Forge, ComfyUI, NovelAI, InvokeAI, Fooocus, SwarmUI and Midjourney, generator names in EXIF/XMP/PNG fields (about 35 tools), and camera EXIF. | [`container.ts`](src/lib/detect/container.ts), [`metadata/`](src/lib/detect/metadata/), [`generators.ts`](src/lib/detect/generators.ts)  |
| **Neural detectors**           | [Community Forensics ViT-S](https://huggingface.co/buildborderless/CommunityForensics-DeepfakeDet-ViT) (CVPR 2025, trained on 4,803 generators, MIT) and the [SMOGY Swin-B](https://huggingface.co/Smogy/SMOGY-Ai-images-detector) detector (CC BY-NC 4.0). Both run through transformers.js and ONNX Runtime Web in a Web Worker.                                                        | [`models.ts`](src/lib/detect/models.ts), [`detector.worker.ts`](src/workers/detector.worker.ts)                                          |
| **Visual forensics**           | Error-level analysis, the noise residual, and the Fourier spectrum of the residual, which shows the periodic artefacts left by up-sampling. These are visual aids for a human and are not part of the score.                                                                                                                                                                              | [`forensics.ts`](src/lib/detect/forensics.ts)                                                                                            |

[`verdict.ts`](src/lib/detect/verdict.ts) fuses the evidence:

- If the metadata declares the image AI-generated or AI-edited, that decides the verdict.
- A validly signed camera capture wins when the detectors agree with it.
- Otherwise the detector ensemble decides (50% mean + 50% max, because the two models catch different generators), and real camera EXIF lowers the score slightly.

### Limits

- Metadata is easy to strip. Most social networks and messaging apps remove it.
- Screenshots, heavy JPEG compression and resizing weaken the detectors, and brand-new generators may not be recognised.
- Invisible watermarks such as Google SynthID can only be checked with the vendor's own tools.
- SMOGY's licence is non-commercial. Swap it out in [`model-info.ts`](src/lib/detect/model-info.ts) before any commercial use.

## Offline-first PWA

The app is an installable Progressive Web App and works without a network once it has been loaded.

- **Service worker** ([`service-worker.ts`](src/pwa/service-worker.ts)). [`build.ts`](build.ts) generates `sw.js` for each release, with a content-hashed list of every file. On install it caches the app shell under the release's name. On activate it deletes older releases' caches.
- **Automatic updates** ([`register.ts`](src/pwa/register.ts), [`use-pwa.ts`](src/pwa/use-pwa.ts)). The browser always revalidates `sw.js` (`updateViaCache: "none"`, served with `no-cache`). Open tabs also check for a new release every 30 minutes and whenever they become visible. A new release activates at once (`skipWaiting` + `clients.claim`) and the page reloads itself. If an analysis is running, the page offers a reload instead.
- **Models offline.** transformers.js keeps the models and the ONNX Runtime WebAssembly in the browser's Cache Storage. The runtime URLs include its version, so an upgrade never mixes old and new files. **Make available offline** downloads everything in advance and asks the browser to persist the storage.
- **Installed app.** The web app manifest registers the app as an "Open with…" handler for images on desktop (`file_handlers`).

## SEO and AI readiness

[`src/content/site.ts`](src/content/site.ts) is the single source of the public copy. The landing page, `<head>`, JSON-LD, `llms.txt` and the manifest are all generated from it.

- The landing page is **prerendered** into `index.html` at build time ([`prerender.tsx`](src/prerender.tsx)) and hydrated in the browser. Crawlers that don't run JavaScript still see the full content, including the FAQ answers.
- **Structured data** ([`seo.ts`](src/seo/seo.ts)): `WebSite`, `WebApplication` (free) and `FAQPage` JSON-LD, Open Graph and Twitter cards with a 1200×630 preview image, and a canonical URL.
- **Crawler files**: `robots.txt` explicitly allows AI assistants and search crawlers (GPTBot, ClaudeBot, PerplexityBot, Google-Extended…). It also writes `sitemap.xml` and an [`llms.txt`](https://llmstxt.org) summary in Markdown.

Set `SITE_URL` at build time to get absolute URLs, the canonical link and the sitemap:

```bash
SITE_URL=https://slop.example.com bun run build
```

Icons and the social preview image are generated from the [`Logo`](src/components/brand/Logo.tsx) component with `bun run assets`.

## Development

```bash
bun install
bun dev                  # http://localhost:3000 with hot reload
bun run build            # static site in ./dist
bun run preview          # serve ./dist with production headers, to try the PWA and offline mode
bun run verify           # type check + lint + tests (what the Docker build runs)
bun test                 # tests only
bun run lint             # Biome: formatting, lint, import order, Tailwind class order
bun run format           # apply Biome's safe fixes
bun run fixtures         # regenerate the image fixtures in tests/fixtures
bun run evaluate <images-or-dirs>   # run the full pipeline on local files
```

`bun run evaluate` reports accuracy if the file names contain `ai`/`fake` or `real` as a separate word (e.g. `ai_01.png`, `real-cat.jpg`).

Bun's HTML bundler does not follow `new Worker(...)`. For that reason the detector worker and the WebAssembly binaries are served from fixed paths (`/detector.worker.js`, `/c2pa.wasm`, `/ort/*`). The dev server in [`src/index.ts`](src/index.ts) serves them, and [`build.ts`](build.ts) emits them for production. Both get the file list from [`src/server/assets.ts`](src/server/assets.ts).

### Tests

| Folder                                                                   | Covers                                                                                                                                    |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| [`tests/lib/detect`](tests/lib/detect)                                   | Container parsing, metadata signals, C2PA summaries, verdict rules, model pre/post-processing, forensics, and the worker client protocol. |
| [`tests/lib/detect/fixtures.test.ts`](tests/lib/detect/fixtures.test.ts) | End-to-end metadata analysis of every file in [`tests/fixtures`](tests/fixtures), with the expected signals and verdict.                  |
| [`tests/lib/analysis`](tests/lib/analysis)                               | The analysis reducer and selectors, and the `useImageAnalysis` hook with fake side effects.                                               |
| [`tests/pwa`](tests/pwa)                                                 | Precache manifest, cache housekeeping, update checks, and the real service worker running against in-memory caches.                       |
| [`tests/seo`](tests/seo), [`tests/server`](tests/server)                 | JSON-LD, head tags, robots/sitemap/llms.txt, the manifest, and the static asset list.                                                     |
| [`tests/components`](tests/components)                                   | Components with Testing Library on happy-dom: the drop zone, results cards, the whole App flow, and hydration of the prerendered HTML.    |
| [`tests/deploy.test.ts`](tests/deploy.test.ts)                           | The nginx config sends the same security headers and caching rules as the code expects.                                                   |

## Deployment (Docker / Dokploy)

The [`Dockerfile`](Dockerfile) installs dependencies and runs `bun run verify`, so a failing test or lint error stops the deploy. It then builds `dist/` and serves it with unprivileged nginx on port **8080**. [`nginx.conf`](nginx.conf) adds:

- gzip, including WebAssembly;
- immutable caching for hashed bundles, and `no-cache` (ETag revalidation) for everything else, so a new release is picked up immediately;
- an SPA fallback and a `/healthz` endpoint, which the image's `HEALTHCHECK` uses;
- security headers from [`nginx-security-headers.conf`](nginx-security-headers.conf): a strict CSP (which only allows Hugging Face for model downloads), and COOP/COEP (`credentialless`) for cross-origin isolation, which lets ONNX Runtime use several threads.

In Dokploy:

1. Create an **Application**, with source set to this repository and **Build Type: Dockerfile** (path `Dockerfile`).
2. Under **Environment → Build-time arguments**, set `SITE_URL=https://your.domain/`. It is optional, but needed for the canonical URL and sitemap.
3. Under **Domains**, add your domain with **Container Port 8080** and HTTPS enabled. Traefik terminates TLS.
4. Deploy. The container reports healthy once `/healthz` responds.

TLS is required in production: service workers and installation only work on HTTPS (or `localhost`).
