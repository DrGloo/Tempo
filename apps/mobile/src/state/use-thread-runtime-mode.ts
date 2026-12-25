import { useAtomValue } from "@effect/atom-react";
import { type ScopedThreadRef } from "@drgloo/contracts/environment";
import { type RuntimeMode } from "@drgloo/contracts/providerPolicy";

import { scopedThreadKey } from "../lib/scopedEntities";
import { useQuietThreadShell } from "./entities";
import {
  pendingThreadCreationOutcomesAtom,
  selectThreadCreationDetail,
} from "./pending-thread-creation";
import { resolveThreadOnServer, setThreadRuntimeMode } from "./thread-runtime-mode";
import { useQuietThreadStructure } from "./use-thread-detail";
import { useThreadOutboxMessages } from "./use-thread-outbox";

/** The permission-mode pick for a thread route's thread, applied as `setThreadRuntimeMode` says. */
export function useThreadRuntimeModePick(ref: ScopedThreadRef): (mode: RuntimeMode) => void {
  const threadKey = scopedThreadKey(ref.environmentId, ref.threadId);
  const shell = useQuietThreadShell(ref);
  const { pendingCreation, detailRef } = selectThreadCreationDetail({
    threadRef: ref,
    threadKey,
    queuedMessagesByThreadKey: useThreadOutboxMessages(),
    outcomes: useAtomValue(pendingThreadCreationOutcomesAtom),
  });
  const structure = useQuietThreadStructure(detailRef);
  const onServer = resolveThreadOnServer({
    thread: shell,
    projection: structure?.projection,
    creation: pendingCreation,
  });
  return (mode) =>
    setThreadRuntimeMode({ environmentId: ref.environmentId, threadId: ref.threadId }, mode, {
      onServer,
    });
}
