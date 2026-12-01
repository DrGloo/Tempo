import { THEME_BACKGROUND_MIME_TYPES } from "@drgloo/contracts";
import { useAtomValue } from "@effect/atom-react";
import { errorDisplayMessage } from "@drgloo/client-runtime/errors";
import { ImageIcon, ImageOffIcon } from "lucide-react";
import { useRef, type ChangeEvent } from "react";
import { T, useGT, useMessages } from "gt-react";

import { localEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { themeServerEnvironmentThemesAtom } from "../../state/server";
import {
  removePublishedThemeBackground,
  themeBackgroundEnvironment,
  uploadPublishedThemeBackground,
} from "../../state/themeBackgroundActions";
import {
  describeThemeBackgroundProblem,
  validateThemeBackgroundFile,
} from "../../themeBackgroundStore";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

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

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const problem = validateThemeBackgroundFile(file);
    if (problem !== null) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Couldn’t set background image"),
          description: describeThemeBackgroundProblem(problem, messages),
        }),
      );
      return;
    }
    void uploadPublishedThemeBackground(environmentId, themeId, file).catch((cause: unknown) =>
      fail(gt("Couldn’t set background image"), cause),
    );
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
    </>
  );
}
