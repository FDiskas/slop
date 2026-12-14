import type { SVGProps } from 'react';

/** Inline so it renders identically when prerendered and needs no request. public/icons/* and og-image.png are generated from it (`bun run assets`). */
export function Logo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" {...props}>
      <rect width="64" height="64" rx="16" fill="#0f172a" />
      <circle cx="28" cy="28" r="14" fill="none" stroke="#a78bfa" strokeWidth="5" />
      <path d="M38.5 38.5 50 50" fill="none" stroke="#a78bfa" strokeWidth="6" strokeLinecap="round" />
      <path d="M28 20l2.2 5.8L36 28l-5.8 2.2L28 36l-2.2-5.8L20 28l5.8-2.2z" fill="#f0abfc" />
    </svg>
  );
}
