import { offersLinkedEnvironments } from "@drgloo/client-runtime/link-request";
import type { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";

import { createThreadDialog } from "../components/chat/threadOverlayRetention";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentServerConfigsAtom } from "./server";
import { threadHandoffEnvironment } from "./threadHandoffRpc";

export { threadHandoffEnvironment };

export const threadHandoffDialog = createThreadDialog("thread-handoff:dialog-thread");
export const openThreadHandoffDialog = threadHandoffDialog.open;

export const canMoveThreadsAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make(
    (get) =>
      get(threadHandoffEnvironment.start.permissionAtom(environmentId)) &&
      offersLinkedEnvironments(get(environmentServerConfigsAtom).get(environmentId)),
  ).pipe(Atom.withLabel(`thread-handoff:can-move:${environmentId}`)),
);

export function readCanMoveThreads(environmentId: EnvironmentId): boolean {
  return appAtomRegistry.get(canMoveThreadsAtom(environmentId));
}

/** Failed moves this client closed, hidden until the environment clears them. */
export const dismissedThreadHandoffsAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(
  Atom.keepAlive,
  Atom.withLabel("thread-handoff:dismissed"),
);
