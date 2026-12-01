import { THEME_BACKGROUND_MAX_BYTES, THEME_BACKGROUND_MIME_TYPES } from "@drgloo/contracts";
import { ImageIcon, Trash2Icon } from "lucide-react";
import { useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { T, useGT, useMessages } from "gt-react";

import { Button } from "../ui/button";
import {
  getThemeBackgroundDisplayUrl,
  subscribeThemeBackgroundDisplay,
} from "../../themeBackground";
import {
  describeThemeBackgroundProblem,
  validateThemeBackgroundFile,
  type ThemeBackgroundProblem,
} from "../../themeBackgroundStore";

export type ThemeBackgroundDraft =
  | { readonly kind: "unchanged" }
  | { readonly kind: "file"; readonly file: File }
  | { readonly kind: "removed" };

export function ThemeBackgroundSection({
  hasImage,
  onDraftChange,
}: {
  readonly hasImage: boolean;
  readonly onDraftChange: (draft: ThemeBackgroundDraft) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const inputRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<ThemeBackgroundProblem | null>(null);
  const displayUrl = useSyncExternalStore(
    subscribeThemeBackgroundDisplay,
    getThemeBackgroundDisplayUrl,
    () => null,
  );

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const nextProblem = validateThemeBackgroundFile(file);
    setProblem(nextProblem);
    if (nextProblem !== null) return;
    onDraftChange({ kind: "file", file });
  };

  const remove = () => {
    setProblem(null);
    onDraftChange({ kind: "removed" });
  };

  return (
    <div className="space-y-2" id="theme-background-image">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">
            <T>Background image</T>
          </p>
          <p className="text-xs text-muted-foreground">
            {gt(
              "JPEG, PNG, WebP, or GIF up to {mb} MB. Shown behind the sidebar and conversation. Lower glass opacity to see more of it.",
              { mb: THEME_BACKGROUND_MAX_BYTES / (1024 * 1024) },
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            size="xs"
            type="button"
            variant="secondary"
            onClick={() => inputRef.current?.click()}
          >
            <ImageIcon />
            {hasImage ? gt("Replace") : gt("Choose")}
          </Button>
          {hasImage ? (
            <Button
              aria-label={gt("Remove background image")}
              size="icon-xs"
              type="button"
              variant="ghost"
              onClick={remove}
            >
              <Trash2Icon />
            </Button>
          ) : null}
        </div>
      </div>
      <input
        accept={THEME_BACKGROUND_MIME_TYPES.join(",")}
        className="sr-only"
        ref={inputRef}
        type="file"
        onChange={onFile}
      />
      {hasImage && displayUrl ? (
        <div
          aria-hidden
          className="h-24 overflow-hidden rounded-lg border border-border bg-muted bg-cover bg-center"
          style={{ backgroundImage: `url("${displayUrl}")` }}
        />
      ) : null}
      {problem ? (
        <p aria-live="polite" className="text-sm text-destructive">
          {describeThemeBackgroundProblem(problem, messages)}
        </p>
      ) : null}
    </div>
  );
}
