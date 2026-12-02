import { T, useMessages } from "gt-react";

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

export function ThemeBackgroundGalleryDialog({
  open,
  onOpenChange,
  onPick,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onPick: (loop: ThemeBackgroundLoop) => void;
}) {
  const m = useMessages();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-2xl" showCloseButton>
        <DialogHeader>
          <DialogTitle>
            <T>Background gallery</T>
          </DialogTitle>
          <DialogDescription>
            <T>Built-in loops. Thumbnails stay still; animation starts after you save.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div
            className="grid grid-cols-2 gap-3 sm:grid-cols-3"
            data-theme-background-gallery
            role="list"
          >
            {THEME_BACKGROUND_LOOPS.map((loop) => (
              <button
                key={loop.id}
                className="flex flex-col items-stretch gap-2 rounded-lg border border-border bg-card p-2 text-left text-card-foreground outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                data-theme-background-gallery-item={loop.id}
                role="listitem"
                type="button"
                onClick={() => {
                  onPick(loop);
                  onOpenChange(false);
                }}
              >
                <span
                  aria-hidden
                  className="aspect-video w-full overflow-hidden rounded-md bg-muted bg-cover bg-center"
                  style={{ backgroundImage: `url("${loop.posterUrl}")` }}
                />
                <span className="px-0.5 text-sm font-medium">
                  {themeBackgroundLoopName(loop.id, m)}
                </span>
              </button>
            ))}
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
