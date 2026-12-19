import { scopedThreadKey } from "@drgloo/client-runtime/environment";
import type { EnvironmentThreadShell } from "@drgloo/client-runtime/state/models";
import { threadCanStartHandoff } from "@drgloo/client-runtime/state/peerLinks";
import type {
  EnvironmentId,
  ProjectId,
  ScopedThreadRef,
  ThreadWorkspaceDestination,
} from "@drgloo/contracts";
import { Atom } from "effect/reactivity";

import { dispatchCommandPalette, useCommandPaletteStore } from "../commandPaletteStore";
import { registerThreadOverlay } from "../components/chat/threadOverlayRetention";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { projectEnvironment } from "./projects";
import { environmentServerConfigsAtom } from "./server";

export interface ThreadWorkspaceDialogRequest {
  readonly id: number;
  readonly thread: ScopedThreadRef;
  readonly mode: "project" | "scratch";
  /** Preselected destination, set when the thread was dropped on a project folder. */
  readonly projectId?: ProjectId;
}

export const threadWorkspaceDialogAtom = Atom.make<ThreadWorkspaceDialogRequest | null>(null).pipe(
  Atom.keepAlive,
);

registerThreadOverlay((shown) => {
  const current = appAtomRegistry.get(threadWorkspaceDialogAtom);
  if (current !== null && !shown(scopedThreadKey(current.thread))) {
    appAtomRegistry.set(threadWorkspaceDialogAtom, null);
  }
  const palette = useCommandPaletteStore.getState();
  if (
    palette.open &&
    palette.openIntent?.kind === "change-workspace-folder" &&
    !shown(scopedThreadKey(palette.openIntent.target.thread))
  ) {
    dispatchCommandPalette({ _tag: "SetOpen", open: false });
  }
});

let nextRequestId = 0;

export function openThreadWorkspaceDialog(
  thread: ScopedThreadRef,
  mode: ThreadWorkspaceDestination["type"],
  projectId?: ProjectId,
) {
  if (mode === "directory" || mode === "project-directory") {
    return;
  }
  appAtomRegistry.set(threadWorkspaceDialogAtom, {
    id: ++nextRequestId,
    thread,
    mode,
    ...(projectId !== undefined ? { projectId } : {}),
  });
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

export function readCanMoveThreadWorkspace(environmentId: EnvironmentId) {
  return appAtomRegistry.get(canMoveThreadWorkspaceAtom(environmentId));
}

/** The limits "Move to project" in the thread menu and a drop on a project folder share. */
export function canMoveThreadWorkspace(
  thread: Pick<EnvironmentThreadShell, "environmentId" | "lineage" | "handoff">,
) {
  return (
    thread.lineage.relationshipToParent !== "subagent" &&
    threadCanStartHandoff(thread.handoff) &&
    readCanMoveThreadWorkspace(thread.environmentId)
  );
}
