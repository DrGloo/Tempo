import { scopedThreadKey } from "@drgloo/client-runtime/environment";
import type { EnvironmentId, ScopedThreadRef, ThreadWorkspaceDestination } from "@drgloo/contracts";
import { Atom } from "effect/reactivity";

import { registerThreadOverlay } from "../components/chat/threadOverlayRetention";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { projectEnvironment } from "./projects";
import { environmentServerConfigsAtom } from "./server";

export interface ThreadWorkspaceDialogRequest {
  readonly thread: ScopedThreadRef;
  readonly mode: "project" | "scratch";
}

export const threadWorkspaceDialogAtom = Atom.make<ThreadWorkspaceDialogRequest | null>(null).pipe(
  Atom.keepAlive,
);

registerThreadOverlay((threadKey) => {
  const current = appAtomRegistry.get(threadWorkspaceDialogAtom);
  if (current !== null && scopedThreadKey(current.thread) !== threadKey) {
    appAtomRegistry.set(threadWorkspaceDialogAtom, null);
  }
});

export function openThreadWorkspaceDialog(
  thread: ScopedThreadRef,
  mode: ThreadWorkspaceDestination["type"],
) {
  if (mode === "directory" || mode === "project-directory") {
    return;
  }
  appAtomRegistry.set(threadWorkspaceDialogAtom, { thread, mode });
}

/** Closes the dialog only while it still shows `request`, so a late move result spares a newer one. */
export function closeThreadWorkspaceDialog(request: ThreadWorkspaceDialogRequest) {
  if (appAtomRegistry.get(threadWorkspaceDialogAtom) === request) {
    appAtomRegistry.set(threadWorkspaceDialogAtom, null);
  }
}

export const canMoveThreadWorkspaceAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get) => {
    const permitted = get(projectEnvironment.moveThreadWorkspace.permissionAtom(environmentId));
    return (
      permitted &&
      get(environmentServerConfigsAtom).get(environmentId)?.environment.capabilities
        .threadWorkspaceMoves === true
    );
  }),
);
