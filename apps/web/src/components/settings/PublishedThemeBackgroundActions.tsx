import { THEME_BACKGROUND_MIME_TYPES } from "@drgloo/contracts/assets";
import { useAtomValue } from "@effect/atom-react";
import { errorDisplayMessage } from "@drgloo/client-runtime/errors";
import { ImageIcon, ImageOffIcon, ImagesIcon } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { T, useGT } from "gt-react";
import { useMessages } from "../../i18n/messages";

import { persistClientSettingsPatch, useClientSettings } from "../../hooks/useSettings";
import { localEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { themeServerEnvironmentThemesAtom } from "../../state/server";
import {
  removePublishedThemeBackground,
  themeBackgroundEnvironment,
  uploadPublishedThemeBackground,
} from "../../state/themeBackgroundActions";
import { themeBackgroundLoopAsFile, type ThemeBackgroundLoop } from "../../themeBackgroundGallery";
import { classifyThemeBackgroundBytes } from "../../themeBackgroundStill";
import {
  describeThemeBackgroundProblem,
  themeBackgroundMimeType,
  validateThemeBackgroundFile,
} from "../../themeBackgroundStore";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ThemeBackgroundGalleryDialog } from "./ThemeBackgroundGalleryDialog";

/** Card actions that write a published theme's wallpaper on the environment; the theme stream repaints. */
export function PublishedThemeBackgroundActions({
  themeId,
  label,
}: {
  readonly themeId: string;
  readonly label: string;
}) {
  const gt = useGT();
  const messages = useMessages();
  const inputRef = useRef<HTMLInputElement>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const animateBackgrounds = useClientSettings((settings) => settings.animateBackgrounds);
  const environmentId = useAtomValue(localEnvironmentIdAtom);
  const canWrite = useAtomValue(
    themeBackgroundEnvironment.createUploadUrl.permissionAtom(environmentId),
  );
  const hasBackground = useAtomValue(
    themeServerEnvironmentThemesAtom,
    (themes) => themes?.find((theme) => theme.id === themeId)?.background !== undefined,
  );
  if (!canWrite || environmentId === null) return null;

  const fail = (title: string, cause: unknown) =>
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description:
          cause instanceof Error
            ? (errorDisplayMessage(cause, messages) ?? cause.message)
            : gt("Try again."),
      }),
    );

  const upload = (file: File) => {
    const mimeType = themeBackgroundMimeType(file);
    const problem = validateThemeBackgroundFile(file);
    if (problem !== null) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Couldn’t set background image"),
          description: describeThemeBackgroundProblem(problem, messages, mimeType),
        }),
      );
      return;
    }
    void uploadPublishedThemeBackground(environmentId, themeId, file)
      .then(async () => {
        if (animateBackgrounds) return;
        const kind = classifyThemeBackgroundBytes(new Uint8Array(await file.arrayBuffer()));
        if (kind === "static") return;
        toastManager.add(
          stackedThreadToast({
            type: "info",
            title: gt("Background stays still"),
            description: gt("Turn on Animate backgrounds to play it."),
            actionProps: {
              children: gt("Turn on"),
              onClick: () => persistClientSettingsPatch({ animateBackgrounds: true }),
            },
          }),
        );
      })
      .catch((cause: unknown) => fail(gt("Couldn’t set background image"), cause));
  };

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    upload(file);
  };

  const onGalleryPick = (loop: ThemeBackgroundLoop) => {
    void themeBackgroundLoopAsFile(loop)
      .then(upload)
      .catch((cause: unknown) => fail(gt("Couldn’t set background image"), cause));
  };

  return (
    <>
      <input
        accept={THEME_BACKGROUND_MIME_TYPES.join(",")}
        className="sr-only"
        ref={inputRef}
        tabIndex={-1}
        type="file"
        onChange={onFile}
      />
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-label={gt("Open background gallery for {label}", { label })}
              size="icon-xs"
              variant="ghost"
              onClick={(event) => {
                event.stopPropagation();
                setGalleryOpen(true);
              }}
            >
              <ImagesIcon />
            </Button>
          }
        />
        <TooltipPopup>
          <T>Background gallery</T>
        </TooltipPopup>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-label={
                hasBackground
                  ? gt("Replace background image for {label}", { label })
                  : gt("Set background image for {label}", { label })
              }
              size="icon-xs"
              variant="ghost"
              onClick={(event) => {
                event.stopPropagation();
                inputRef.current?.click();
              }}
            >
              <ImageIcon />
            </Button>
          }
        />
        <TooltipPopup>
          {hasBackground ? <T>Replace background image</T> : <T>Set background image</T>}
        </TooltipPopup>
      </Tooltip>
      {hasBackground ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label={gt("Remove background image from {label}", { label })}
                size="icon-xs"
                variant="ghost"
                onClick={(event) => {
                  event.stopPropagation();
                  void removePublishedThemeBackground(environmentId, themeId).catch(
                    (cause: unknown) => fail(gt("Couldn’t remove background image"), cause),
                  );
                }}
              >
                <ImageOffIcon />
              </Button>
            }
          />
          <TooltipPopup>
            <T>Remove background image</T>
          </TooltipPopup>
        </Tooltip>
      ) : null}
      <ThemeBackgroundGalleryDialog
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        onPick={onGalleryPick}
      />
    </>
  );
}
