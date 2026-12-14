import { Sparkles } from 'lucide-react';
import { Separator } from '@/components/ui/separator';
import { SITE } from '@/content/site';

export function SiteFooter() {
  return (
    <footer className="mt-16 text-xs leading-relaxed text-muted-foreground">
      <Separator className="mb-6" />
      <p className="flex items-start gap-2">
        <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>
          No detector is perfect. Metadata can be stripped or forged, and heavy compression, screenshots or resizing
          weaken the neural detectors. New generators may not be recognised. Invisible watermarks such as Google SynthID
          need the vendor's own tools and cannot be checked here. Treat the result as one piece of evidence, not proof.
        </span>
      </p>
      <p className="mt-3">
        {SITE.name} · runs entirely in your browser ·{' '}
        <a className="underline underline-offset-2 hover:text-foreground" href="llms.txt">
          llms.txt
        </a>
      </p>
    </footer>
  );
}
