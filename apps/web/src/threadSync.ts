import type { ThreadSyncPhase } from "@drgloo/client-runtime/state/threads";
import { m } from "~/i18n/messages";
import { msg } from "gt-react";

import type { MessageResolver } from "./i18n/messages";

export function threadSyncLabel(phase: ThreadSyncPhase, resolve: MessageResolver = m): string {
  switch (phase) {
    case "loading":
      return resolve(msg("Loading messages..."));
    case "syncing":
      return resolve(msg("Syncing messages..."));
    case "failed":
      return resolve(msg("Could not sync messages"));
  }
}
