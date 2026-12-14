import { ImageUp } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface Props {
  onFile: (file: File) => void;
  compact?: boolean;
}

const EXTRA_EXTENSIONS = /\.(heic|heif|avif|webp|jxl)$/i;
export const ACCEPT = 'image/*,.heic,.heif,.avif,.webp';

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || EXTRA_EXTENSIONS.test(file.name);
}

/** First image among dropped/pasted files or clipboard items. */
export function firstImage(list: FileList | DataTransferItemList | null | undefined): File | undefined {
  if (!list) return undefined;
  for (const item of Array.from(list as ArrayLike<File | DataTransferItem>)) {
    const file = item instanceof File ? item : item.kind === 'file' ? item.getAsFile() : null;
    if (file && isImageFile(file)) return file;
  }
  return undefined;
}

/** Drop zone + file picker; also accepts images pasted anywhere on the page. */
export function Dropzone({ onFile, compact = false }: Props) {
  const inputId = useId();
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = firstImage(e.clipboardData?.items);
      if (!file) return;
      e.preventDefault();
      onFile(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [onFile]);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const file = firstImage(e.dataTransfer.files);
      if (file) onFile(file);
    },
    [onFile]
  );

  return (
    <label
      htmlFor={inputId}
      data-dragging={dragging || undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn(
        'group relative flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-white/15 bg-white/[0.03] text-center transition-colors',
        'hover:border-violet-400/60 hover:bg-violet-400/[0.06] has-[:focus-visible]:border-violet-400 data-[dragging]:border-violet-400 data-[dragging]:bg-violet-400/10',
        compact ? 'gap-2 px-4 py-4' : 'gap-4 px-6 py-14 sm:py-20'
      )}
    >
      <input
        id={inputId}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = '';
        }}
      />
      <span
        className={cn(
          'flex items-center justify-center rounded-full bg-violet-500/15 text-violet-300 ring-1 ring-violet-400/30 transition-transform group-hover:scale-105',
          compact ? 'size-9' : 'size-16'
        )}
      >
        <ImageUp className={compact ? 'size-4' : 'size-7'} aria-hidden="true" />
      </span>
      {compact ? (
        <span className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Check another image</span> · drop, paste or click
        </span>
      ) : (
        <span className="space-y-3">
          <span className="block text-lg font-medium">Drop an image here or paste it</span>
          <Button asChild size="lg" className="pointer-events-none">
            <span>Choose a picture</span>
          </Button>
          <span className="block text-sm text-muted-foreground">
            JPEG, PNG, WebP, AVIF, HEIC (Safari) · the file never leaves your device
          </span>
        </span>
      )}
    </label>
  );
}
