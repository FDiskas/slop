# syntax=docker/dockerfile:1

# ---- Build: install, verify (types, lint, tests), bundle into dist/ ----
ARG BUN_VERSION=1.4
FROM oven/bun:${BUN_VERSION} AS build
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
# Public URL of the site, e.g. https://slop.example.com/ - enables the canonical
# link, absolute social-preview URLs and sitemap.xml. Optional.
ARG SITE_URL=""
ENV SITE_URL=${SITE_URL}
RUN bun run verify && bun run build

# ---- Serve: static files with nginx, unprivileged, port 8080 ----
FROM nginxinc/nginx-unprivileged:stable-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
