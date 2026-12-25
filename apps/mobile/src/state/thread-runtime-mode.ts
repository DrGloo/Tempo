import { runAtomCommand, squashAtomCommandFailure } from "@drgloo/client-runtime/state/runtime";
import { errorDisplayMessage } from "@drgloo/client-runtime/errors";
import { AuthOrchestrationOperateScope } from "@drgloo/contracts/auth";
import { type EnvironmentId, type ThreadId } from "@drgloo/contracts/baseSchemas";
import { type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { msg } from "gt-react-native";

import * as Dialog from "../components/ui/Dialog";
import { m } from "../i18n/messages";
import { scopedThreadKey } from "../lib/scopedEntities";
import { appAtomRegistry } from "./atom-registry";
import type { PendingThreadCreation } from "./pending-thread-creation";
import { readEnvironmentScope } from "./session";
import { threadEnvironment } from "./threads";
import { updateComposerDraftSettings } from "./use-composer-drafts";

type ThreadRef = { readonly environmentId: EnvironmentId; readonly threadId: ThreadId };

/**
 * Whether the server has the thread: false while its creation still waits in the outbox,
 * null while nothing about it has loaded. Decided from the thread, not from whether shells
 * have loaded, which they have not right after a reconnect.
 */
export function resolveThreadOnServer(input: {
  readonly thread: object | null;
  readonly projection: object | null | undefined;
  readonly creation: PendingThreadCreation | null;
}): boolean | null {
  if (input.creation !== null && input.creation.outcome?.kind !== "delivered") return false;
  return input.thread !== null || input.projection != null ? true : null;
}

/**
 * Sets the permission mode on the thread at once, so a turn started over MCP, from another
 * client or on a schedule runs under the mode the picker shows. A thread still being created
 * runs its first turn under the mode its queued message carries, so it refuses the change
 * until it starts; a thread nothing is known about changes nothing.
 */
export function setThreadRuntimeMode(
  ref: ThreadRef,
  runtimeMode: RuntimeMode,
  thread: { readonly onServer: boolean | null },
): void {
  if (thread.onServer === null) return;
  if (!thread.onServer) {
    Dialog.alert(
      m(msg("Could not change the permission mode")),
      m(msg("Change the permission mode once the thread has started.")),
    );
    return;
  }
  if (!readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope)) return;
  // Drafts saved by older builds carry a mode that would otherwise outlive this pick.
  updateComposerDraftSettings(scopedThreadKey(ref.environmentId, ref.threadId), {
    runtimeMode: undefined,
  });
  void runAtomCommand(
    appAtomRegistry,
    threadEnvironment.setRuntimeMode,
    { environmentId: ref.environmentId, input: { threadId: ref.threadId, runtimeMode } },
    { label: "change permission mode", reportFailure: true, reportDefect: true },
  ).then((result) => {
    if (result._tag === "Success") return;
    const error = squashAtomCommandFailure(result);
    Dialog.alert(
      m(msg("Could not change the permission mode")),
      errorDisplayMessage(error, m) ?? m(msg("Try again.")),
    );
  });
}
