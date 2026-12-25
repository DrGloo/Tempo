import { thrownErrorMessage } from "@drgloo/client-runtime/errors";
import { type ScopedThreadRef } from "@drgloo/contracts/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@drgloo/client-runtime/state/runtime";
import { msg } from "gt-react";
import { ArchiveIcon } from "lucide-react";
import { useState } from "react";

import { useThreadActions } from "../../hooks/useThreadActions";
import { m, type MessageResolver, useMessages } from "../../i18n/messages";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";

const ARCHIVED_SEND_BLOCK = msg("Unarchive this thread to send messages");

/** Without `onUnarchive` the notice only explains; the connection cannot change threads. */
function archivedThreadBannerItem(
  {
    onUnarchive,
    unarchiving,
  }: { readonly onUnarchive: (() => void) | null; readonly unarchiving: boolean },
  resolve: MessageResolver = m,
): ComposerBannerStackItem {
  return {
    id: "archived-thread",
    variant: "info",
    icon: <ArchiveIcon />,
    title: resolve(msg("This thread is archived")),
    description: resolve(ARCHIVED_SEND_BLOCK),
    ...(onUnarchive === null
      ? {}
      : {
          actions: (
            <Button size="xs" variant="ghost" disabled={unarchiving} onClick={onUnarchive}>
              {resolve(msg("Unarchive", { $context: "verb, restores an archived thread" }))}
            </Button>
          ),
        }),
  };
}

/** The server refuses messages to an archived thread, so its composer says so and offers the way out. */
export function useArchivedThreadNotice(input: {
  readonly threadRef: ScopedThreadRef;
  readonly archived: boolean;
  readonly canOperateThread: boolean;
}): {
  readonly bannerItem: ComposerBannerStackItem | null;
  readonly sendDisabledReason: string | null;
} {
  const resolve = useMessages();
  const { unarchiveThread } = useThreadActions();
  const [unarchiving, setUnarchiving] = useState(false);
  if (!input.archived) return { bannerItem: null, sendDisabledReason: null };

  const unarchive = async () => {
    setUnarchiving(true);
    const result = await unarchiveThread(input.threadRef);
    setUnarchiving(false);
    if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: resolve(msg("Failed to unarchive thread")),
        description:
          error instanceof Error
            ? (thrownErrorMessage(error, resolve) ?? error.message)
            : resolve(msg("An error occurred.")),
      }),
    );
  };
  return {
    bannerItem: archivedThreadBannerItem(
      { onUnarchive: input.canOperateThread ? () => void unarchive() : null, unarchiving },
      resolve,
    ),
    sendDisabledReason: resolve(ARCHIVED_SEND_BLOCK),
  };
}
