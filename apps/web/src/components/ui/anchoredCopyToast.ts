import type { RefObject } from "react";
import { type MessageResolver } from "~/i18n/messages";
import { msg } from "gt-react";

import { anchoredToastManager } from "./toast";

export const ANCHORED_COPY_TOAST_TIMEOUT_MS = 1000;

export function showAnchoredCopyErrorToast(
  ref: RefObject<HTMLButtonElement | null>,
  error: Error,
  m: MessageResolver,
) {
  if (!ref.current) return;
  anchoredToastManager.add({
    type: "error",
    positionerProps: {
      anchor: ref.current,
    },
    title: m(msg("Failed to copy")),
    description: error.message,
  });
}
