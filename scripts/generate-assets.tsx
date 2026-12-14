/**
 * Generates the icon set and social preview image in public/ from the Logo
 * component, so the logo has a single source of truth.
 *
 *   bun run assets
 */
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { Logo } from '../src/components/brand/Logo';
import { SITE } from '../src/content/site';

const out = path.join(import.meta.dir, '..', 'public');
const svg = renderToStaticMarkup(<Logo xmlns="http://www.w3.org/2000/svg" />);
const LOGO_BG = '#0f172a';

const png = (input: string | Buffer, size: number) =>
  sharp(Buffer.from(input)).resize(size, size).png({ compressionLevel: 9 });

/** Full-bleed square with the logo inside the maskable safe zone (centre 80%). */
function padded(size: number, scale: number): string {
  const inner = size * scale;
  const offset = (size - inner) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="${LOGO_BG}"/>
  <svg x="${offset}" y="${offset}" width="${inner}" height="${inner}" viewBox="0 0 64 64">${svg.replace(/^<svg[^>]*>|<\/svg>$/g, '')}</svg>
</svg>`;
}

/** 1200×630 social preview: logo on the site's gradient (no text, so no font dependency). */
function ogImage(): string {
  const inner = svg.replace(/^<svg[^>]*>|<\/svg>$/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <radialGradient id="a" cx="20%" cy="0%" r="80%"><stop offset="0" stop-color="#4c1d95" stop-opacity="0.8"/><stop offset="1" stop-color="${SITE.backgroundColor}" stop-opacity="0"/></radialGradient>
    <radialGradient id="b" cx="100%" cy="10%" r="70%"><stop offset="0" stop-color="#0e7490" stop-opacity="0.5"/><stop offset="1" stop-color="${SITE.backgroundColor}" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1200" height="630" fill="${SITE.backgroundColor}"/>
  <rect width="1200" height="630" fill="url(#a)"/>
  <rect width="1200" height="630" fill="url(#b)"/>
  <g fill="none" stroke="#a78bfa" stroke-opacity="0.18">
    <circle cx="600" cy="315" r="230"/><circle cx="600" cy="315" r="290"/><circle cx="600" cy="315" r="350"/>
  </g>
  <svg x="435" y="150" width="330" height="330" viewBox="0 0 64 64">${inner}</svg>
</svg>`;
}

await Bun.write(path.join(out, 'icons/icon.svg'), `${svg}\n`);
await png(svg, 192).toFile(path.join(out, 'icons/icon-192.png'));
await png(svg, 512).toFile(path.join(out, 'icons/icon-512.png'));
await png(padded(512, 0.7), 512).toFile(path.join(out, 'icons/maskable-512.png'));
await png(padded(180, 0.86), 180).toFile(path.join(out, 'icons/apple-touch-icon.png'));
await sharp(Buffer.from(ogImage())).png({ compressionLevel: 9 }).toFile(path.join(out, 'og-image.png'));
console.log('Assets written to public/');
