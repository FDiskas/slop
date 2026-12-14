import { CloudOff, Lock, WifiOff } from 'lucide-react';
import { Logo } from '@/components/brand/Logo';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { SITE } from '@/content/site';

interface Props {
  online: boolean;
  offlineReady: boolean;
  onHome?: () => void;
}

export function SiteHeader({ online, offlineReady, onHome }: Props) {
  return (
    <header className="mb-8 flex items-center gap-3">
      <a
        href="./"
        onClick={(e) => {
          if (!onHome) return;
          e.preventDefault();
          onHome();
        }}
        className="flex items-center gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Logo className="size-10" />
        <div>
          <p className="text-xl font-semibold tracking-tight">{SITE.name}</p>
          <p className="text-sm text-muted-foreground">{SITE.tagline}</p>
        </div>
      </a>
      <div className="ml-auto flex items-center gap-2">
        {!online && (
          <Badge variant="outline" className="border-amber-400/40 text-amber-300">
            <WifiOff /> Offline
          </Badge>
        )}
        {offlineReady && online && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="outline" className="hidden text-muted-foreground sm:inline-flex">
                <CloudOff /> Works offline
              </Badge>
            </TooltipTrigger>
            <TooltipContent>The app is installed in your browser cache and opens without a network.</TooltipContent>
          </Tooltip>
        )}
        <Badge
          variant="outline"
          className="hidden border-emerald-400/30 bg-emerald-500/10 text-emerald-300 sm:inline-flex"
        >
          <Lock /> 100% in your browser
        </Badge>
      </div>
    </header>
  );
}
