---
name: dokploy-docker
description: Production runs on Dokploy from the Dockerfile; nginx serves dist/ on 8080 with headers shared with src/server/headers.ts
keywords: [dokploy, docker, nginx, csp, coep, healthz, site_url, deploy]
source: user (chose Dokploy for deployments)
updated: 2026-12-14
---

### Rule / Fact
- Dokploy builds the `Dockerfile`: the Bun stage runs `bun run verify` (types + Biome + tests) and then `bun run build`. nginx-unprivileged serves `dist/` on port 8080, with `/healthz` for the health check.
- `SITE_URL` is a build argument. Without it there is no canonical link and no sitemap.
- Security headers live in `src/server/headers.ts`. `nginx-security-headers.conf` must match them, and `tests/deploy.test.ts` enforces that.

### Why
- nginx drops server-level `add_header` in any location that sets its own, so the headers are a snippet included in every location.
- COEP `credentialless` with COOP `same-origin` gives cross-origin isolation, which lets ONNX Runtime use several threads, while still allowing the CORS model downloads from Hugging Face.

### How to apply
- An nginx regex location containing `{` or `}` must be quoted, or nginx reads the brace as the start of the block.
- Do not add `listen [::]:8080`: nginx fails to start on hosts with IPv6 disabled.
- A new external host, for example a new model CDN, needs a `connect-src` entry in both header files.
- nginx and Docker can't run in the devcontainer, so run `nginx -t` in the built image after config changes.

Related: [[devcontainer-limits]]
