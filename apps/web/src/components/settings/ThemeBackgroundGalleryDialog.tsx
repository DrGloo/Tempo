import { useState } from "react";
import { T } from "gt-react";
import { useMessages } from "../../i18n/messages";

import { useMediaQuery } from "../../hooks/useMediaQuery";
import { THEME_BACKGROUND_LOOPS, type ThemeBackgroundLoop } from "../../themeBackgroundGallery";
import { themeBackgroundLoopName } from "../../themeBackgroundLoopNames";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";

function GalleryLoopCard({
  loop,
  livePreview,
  onPick,
  onPreviewStart,
  onPreviewEnd,
}: {
  readonly loop: ThemeBackgroundLoop;
  readonly livePreview: boolean;
  readonly onPick: (loop: ThemeBackgroundLoop) => void;
  readonly onPreviewStart: () => void;
  readonly onPreviewEnd: () => void;
}) {
  const m = useMessages();

  return (
    <button
      className="flex flex-col items-stretch gap-2 rounded-lg border border-border bg-card p-2 text-left text-card-foreground outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      data-theme-background-gallery-item={loop.id}
      role="listitem"
      type="button"
      onBlur={onPreviewEnd}
      onClick={() => {
        onPick(loop);
      }}
      onFocus={onPreviewStart}
      onMouseEnter={onPreviewStart}
      onMouseLeave={onPreviewEnd}
    >
      <span
        aria-hidden
        className="relative aspect-video w-full overflow-hidden rounded-md bg-muted bg-cover bg-center"
        style={{ backgroundImage: `url("${loop.posterUrl}")` }}
      >
        {livePreview ? (
          <video
            className="absolute inset-0 size-full object-cover"
            disablePictureInPicture
            loop
            muted
            playsInline
            poster={loop.posterUrl}
            src={loop.fileUrl}
            autoPlay
          />
        ) : null}
      </span>
      <span className="px-0.5 text-sm font-medium">{themeBackgroundLoopName(loop.id, m)}</span>
    </button>
  );
}

export function ThemeBackgroundGalleryDialog({
  open,
  onOpenChange,
  onPick,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onPick: (loop: ThemeBackgroundLoop) => void;
}) {
  const [previewLoopId, setPreviewLoopId] = useState<string | null>(null);
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) setPreviewLoopId(null);
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogPopup className="max-w-2xl" elevation="overlay" showCloseButton>
        <DialogHeader>
          <DialogTitle>
            <T>Background gallery</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Built-in loops. Hover or focus a card to preview the loop; animation starts for the
              theme after you save.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div
            className="grid grid-cols-2 gap-3 sm:grid-cols-3"
            data-theme-background-gallery
            role="list"
          >
            {THEME_BACKGROUND_LOOPS.map((loop) => (
              <GalleryLoopCard
                key={loop.id}
                livePreview={open && !prefersReducedMotion && previewLoopId === loop.id}
                loop={loop}
                onPick={(picked) => {
                  setPreviewLoopId(null);
                  onPick(picked);
                  onOpenChange(false);
                }}
                onPreviewEnd={() => {
                  setPreviewLoopId((current) => (current === loop.id ? null : current));
                }}
                onPreviewStart={() => {
                  setPreviewLoopId(loop.id);
                }}
              />
            ))}
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
