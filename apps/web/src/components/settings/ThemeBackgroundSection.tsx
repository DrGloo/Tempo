import {
  THEME_BACKGROUND_MAX_BYTES,
  THEME_BACKGROUND_MIME_TYPES,
  THEME_BACKGROUND_VIDEO_MAX_BYTES,
} from "@drgloo/contracts";
import { ImageIcon, ImagesIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { T, useGT, useMessages } from "gt-react";

import { useMediaQuery } from "../../hooks/useMediaQuery";
import { persistClientSettingsPatch, useClientSettings } from "../../hooks/useSettings";
import {
  getThemeBackgroundDisplayUrl,
  getThemeBackgroundVideoSrc,
  subscribeThemeBackgroundDisplay,
} from "../../themeBackground";
import { themeBackgroundLoopAsFile, type ThemeBackgroundLoop } from "../../themeBackgroundGallery";
import { classifyThemeBackgroundBytes, makeVideoPoster } from "../../themeBackgroundStill";
import {
  describeThemeBackgroundProblem,
  themeBackgroundMimeType,
  validateThemeBackgroundFile,
  type ThemeBackgroundMimeType,
  type ThemeBackgroundProblem,
} from "../../themeBackgroundStore";
import { Button } from "../ui/button";
import { ThemeBackgroundGalleryDialog } from "./ThemeBackgroundGalleryDialog";

export type ThemeBackgroundDraft =
  | { readonly kind: "unchanged" }
  | { readonly kind: "file"; readonly file: File }
  | { readonly kind: "removed" };

async function backgroundNeedsAnimationOffer(file: File): Promise<boolean> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = classifyThemeBackgroundBytes(bytes);
  return kind === "video" || kind === "animated-image";
}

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
  const draftVideoObjectUrlRef = useRef<string | null>(null);
  const [problem, setProblem] = useState<ThemeBackgroundProblem | null>(null);
  const [problemMimeType, setProblemMimeType] = useState<ThemeBackgroundMimeType | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [animationOfferVisible, setAnimationOfferVisible] = useState(false);
  const [draftVideoUrl, setDraftVideoUrl] = useState<string | null>(null);
  const animateBackgrounds = useClientSettings((settings) => settings.animateBackgrounds);
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const displayUrl = useSyncExternalStore(
    subscribeThemeBackgroundDisplay,
    getThemeBackgroundDisplayUrl,
    () => null,
  );
  const activeVideoSrc = useSyncExternalStore(
    subscribeThemeBackgroundDisplay,
    getThemeBackgroundVideoSrc,
    () => null,
  );
  const livePreviewVideoSrc =
    animateBackgrounds && !prefersReducedMotion ? (activeVideoSrc ?? draftVideoUrl) : null;

  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- revoke draft object URLs when the section unmounts
  useEffect(() => {
    return () => {
      if (draftVideoObjectUrlRef.current !== null) {
        URL.revokeObjectURL(draftVideoObjectUrlRef.current);
        draftVideoObjectUrlRef.current = null;
      }
    };
  }, []);

  const clearDraftVideoUrl = () => {
    if (draftVideoObjectUrlRef.current !== null) {
      URL.revokeObjectURL(draftVideoObjectUrlRef.current);
      draftVideoObjectUrlRef.current = null;
    }
    setDraftVideoUrl(null);
  };

  const replaceDraftVideoUrl = (file: File | null) => {
    clearDraftVideoUrl();
    if (file === null) return;
    const nextUrl = URL.createObjectURL(file);
    draftVideoObjectUrlRef.current = nextUrl;
    setDraftVideoUrl(nextUrl);
  };

  const acceptFile = (file: File) => {
    const mimeType = themeBackgroundMimeType(file);
    const nextProblem = validateThemeBackgroundFile(file);
    setProblem(nextProblem);
    setProblemMimeType(nextProblem === null ? null : mimeType);
    setPlaybackError(null);
    if (nextProblem !== null) {
      setAnimationOfferVisible(false);
      clearDraftVideoUrl();
      return;
    }
    const finish = async () => {
      onDraftChange({ kind: "file", file });
      if (mimeType?.startsWith("video/")) replaceDraftVideoUrl(file);
      else clearDraftVideoUrl();
      if (animateBackgrounds) {
        setAnimationOfferVisible(false);
        return;
      }
      setAnimationOfferVisible(await backgroundNeedsAnimationOffer(file));
    };
    if (mimeType?.startsWith("video/")) {
      void makeVideoPoster(file).then((poster) => {
        if (poster === null) {
          setPlaybackError(gt("This device cannot play this video."));
          setAnimationOfferVisible(false);
          clearDraftVideoUrl();
          return;
        }
        void finish();
      });
      return;
    }
    void finish();
  };

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    acceptFile(file);
  };

  const onGalleryPick = (loop: ThemeBackgroundLoop) => {
    void themeBackgroundLoopAsFile(loop)
      .then(acceptFile)
      .catch(() => {
        setPlaybackError(gt("Couldn’t load that gallery background."));
        setAnimationOfferVisible(false);
      });
  };

  const remove = () => {
    setProblem(null);
    setProblemMimeType(null);
    setPlaybackError(null);
    setAnimationOfferVisible(false);
    clearDraftVideoUrl();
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
              "JPEG, PNG, WebP, or GIF up to {imageMb} MB, or MP4 or WebM up to {videoMb} MB. Shown behind the sidebar and conversation. Lower glass opacity or background blur to see more of it.",
              {
                imageMb: THEME_BACKGROUND_MAX_BYTES / (1024 * 1024),
                videoMb: THEME_BACKGROUND_VIDEO_MAX_BYTES / (1024 * 1024),
              },
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button size="xs" type="button" variant="secondary" onClick={() => setGalleryOpen(true)}>
            <ImagesIcon />
            {gt("Gallery")}
          </Button>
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
          className="relative h-24 overflow-hidden rounded-lg border border-border bg-muted bg-cover bg-center"
          data-theme-background-thumbnail
          style={{ backgroundImage: `url("${displayUrl}")` }}
        >
          {livePreviewVideoSrc ? (
            <video
              className="absolute inset-0 size-full object-cover"
              disablePictureInPicture
              loop
              muted
              playsInline
              poster={displayUrl}
              src={livePreviewVideoSrc}
              autoPlay
            />
          ) : null}
        </div>
      ) : null}
      {problem ? (
        <p aria-live="polite" className="text-sm text-destructive">
          {describeThemeBackgroundProblem(problem, messages, problemMimeType)}
        </p>
      ) : null}
      {playbackError ? (
        <p aria-live="polite" className="text-sm text-destructive">
          {playbackError}
        </p>
      ) : null}
      {animationOfferVisible ? (
        <p
          aria-live="polite"
          className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
          data-theme-background-animation-offer
        >
          <span>
            <T>Stays still until Animate backgrounds is on.</T>
          </span>
          <Button
            size="xs"
            type="button"
            variant="secondary"
            onClick={() => {
              persistClientSettingsPatch({ animateBackgrounds: true });
              setAnimationOfferVisible(false);
            }}
          >
            <T>Turn on</T>
          </Button>
        </p>
      ) : null}
      <ThemeBackgroundGalleryDialog
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        onPick={onGalleryPick}
      />
    </div>
  );
}
