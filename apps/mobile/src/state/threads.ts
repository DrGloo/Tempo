import { createChildThreadApprovalsAtom } from "@drgloo/client-runtime/state/thread-requests";
import { useAtomMount } from "@effect/atom-react";
import {
  createEnvironmentThreadDetailAtoms,
  createEnvironmentThreadShellAtoms,
  createEnvironmentThreadStateAtoms,
  createThreadActiveAgentCountAtom,
  startIdleThreadPageSaver,
  createOlderSettledThreadAtoms,
  createThreadEnvironmentAtoms,
  createThreadFamilyAtoms,
} from "@drgloo/client-runtime/state/threads";
import {
  createAppReturningAtom,
  createShownConnectionPhaseAtom,
  createSteadyShellAtoms,
} from "@drgloo/client-runtime/state/shell";
import type { EnvironmentId, ThreadId } from "@drgloo/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";

import { environmentCatalog } from "../connection/catalog";
import { connectionAtomRuntime } from "../connection/runtime";
import { scopedThreadKey } from "../lib/scopedEntities";
import { appAtomRegistry } from "./atom-registry";
import { runAtomCommand } from "@drgloo/client-runtime/state/runtime";
import {
  pendingThreadCreationOutcomesAtom,
  selectThreadCreationDetail,
} from "./pending-thread-creation";
import { serverEnvironment } from "./server";
import { environmentShell } from "./shell";
import { environmentPresentations } from "./presentation";
import { threadOutboxManager } from "./thread-outbox";

export const threadFamilies = createThreadFamilyAtoms(
  connectionAtomRuntime,
  environmentShell.stateAtom,
);
export const olderSettledThreads = createOlderSettledThreadAtoms(
  connectionAtomRuntime,
  environmentShell.stateAtom,
);
export const threadEnvironment = createThreadEnvironmentAtoms(
  connectionAtomRuntime,
  threadFamilies.snapshotAtom,
  environmentShell.commandHistoryAtom,
);
export const environmentThreads = createEnvironmentThreadStateAtoms(connectionAtomRuntime);
export const environmentThreadDetails = createEnvironmentThreadDetailAtoms(
  environmentThreads.stateAtom,
);
/** Counts the app's returns from the background; `App.tsx` adds them. */
export const foregroundReturnsAtom = Atom.make(0).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile-foreground-returns"),
);
/** When the app was last opened: null in the background, 0 since its launch. `App.tsx` sets it. */
export const appOpenedAtAtom = Atom.make<number | null>(0).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile-app-opened-at"),
);
export const appReturningAtom = createAppReturningAtom(appOpenedAtAtom);
export const shownConnectionPhaseAtom = createShownConnectionPhaseAtom({
  connectionPhaseAtom: environmentPresentations.connectionPhaseAtom,
  appReturningAtom,
});
export const environmentThreadShells = createEnvironmentThreadShellAtoms({
  catalogValueAtom: environmentCatalog.catalogValueAtom,
  connectionPhaseAtom: shownConnectionPhaseAtom,
  snapshotAtom: threadEnvironment.snapshotAtom,
  shellStateAtom: environmentShell.stateValueAtom,
  threadFamilyAtom: threadFamilies.familyAtom,
  subagentsSourceAtom: environmentThreadDetails.subagentsSourceAtom,
  hiddenThreadTagsAtom: serverEnvironment.hiddenThreadTagsAtom,
  hiddenThreadTagsUnreadAtom: serverEnvironment.hiddenThreadTagsUnreadAtom,
  threadGroupsEnabledAtom: serverEnvironment.threadGroupsEnabledAtom,
});
/**
 * True while a thread list is on screen. The registry drops an unmounted atom one task later, so a
 * view that hands over to another in one commit keeps it true.
 */
const threadListOnScreenAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile-thread-list-on-screen"),
);
const threadListOnScreenMountAtom = Atom.make((get) => {
  const { registry } = get;
  registry.set(threadListOnScreenAtom, true);
  // `get` is closed before finalizers run, so it cannot clear the flag.
  get.addFinalizer(() => registry.set(threadListOnScreenAtom, false));
  return null;
}).pipe(Atom.withLabel("mobile-thread-list-on-screen-mount"));
const noViewAtom = Atom.make(null).pipe(Atom.keepAlive, Atom.withLabel("mobile-no-view"));
const steadyShells = createSteadyShellAtoms({
  catalogValueAtom: environmentCatalog.catalogValueAtom,
  snapshotAtom: threadEnvironment.snapshotAtom,
  shellStateAtom: environmentShell.stateValueAtom,
  rowActionsAtom: threadEnvironment.rowActionsAtom,
  connectionStateAtom: environmentCatalog.stateAtom,
  serverConfigValueAtom: serverEnvironment.configValueAtom,
  foregroundAtom: foregroundReturnsAtom,
  appOpenedAtAtom,
  onScreenAtom: threadListOnScreenAtom,
});
/**
 * True while lists show older rows than the client holds. After the app returns or an
 * environment reconnects, rows wait briefly so that environments that answer close together
 * change a list in one update. Requests and removals do not wait.
 */
export const steadyShellsHoldingAtom = steadyShells.holdingAtom;
/** Environments whose listed rows may be out of date, after a short delay; see client-runtime. */
export const staleThreadRowEnvironmentIdsAtom = steadyShells.staleRowEnvironmentIdsAtom;
/** The same, for hosts checking in rather than retrying: the header's syncing status. */
export const syncingThreadsEnvironmentIdsAtom = steadyShells.syncingEnvironmentIdsAtom;
/** A connected environment still syncs, but the list does not wait for it; see client-runtime. */
export const quietThreadSyncAtom = steadyShells.quietSyncAtom;
/** The environment's socket has not answered since the app came back. */
export const unconfirmedEnvironmentAtom = steadyShells.unconfirmedAtom;

/** Shows every environment's latest rows now, for an action that plans from the list. */
export function showLatestThreadRows() {
  appAtomRegistry.update(steadyShells.latestRequestsAtom, (count) => count + 1);
}

/**
 * Marks a thread list on screen. While none is, rows show as they come, so a list the user
 * returns to shows the latest rows.
 */
export function useThreadListOnScreen(visible: boolean) {
  useAtomMount(visible ? threadListOnScreenMountAtom : noViewAtom);
}

const steadyNavigationShells = createEnvironmentThreadShellAtoms({
  catalogValueAtom: environmentCatalog.catalogValueAtom,
  connectionPhaseAtom: shownConnectionPhaseAtom,
  snapshotAtom: steadyShells.snapshotAtom,
  shellStateAtom: environmentShell.stateValueAtom,
  threadFamilyAtom: threadFamilies.familyAtom,
  hiddenThreadTagsAtom: serverEnvironment.hiddenThreadTagsAtom,
  hiddenThreadTagsUnreadAtom: serverEnvironment.hiddenThreadTagsUnreadAtom,
  threadGroupsEnabledAtom: serverEnvironment.threadGroupsEnabledAtom,
});
const withoutPlaygroundThreads = (
  shellsAtom: typeof steadyNavigationShells.navigationThreadShellsAtom,
): typeof steadyNavigationShells.navigationThreadShellsAtom =>
  Atom.make((get) => get(shellsAtom).filter((thread) => !thread.id.startsWith("playground:")));
export const steadyNavigationThreadShellsAtom = withoutPlaygroundThreads(
  steadyNavigationShells.navigationThreadShellsAtom,
);
/** Search lists read the live rows, so a match that arrives while searching shows. */
export const searchThreadShellsAtom = withoutPlaygroundThreads(
  environmentThreadShells.liveNavigationThreadShellsAtom,
);
export const childThreadApprovalsAtom = createChildThreadApprovalsAtom({
  childThreadInputsAtom: environmentThreadShells.childThreadInputsAtom,
  pendingRequestsAtom: environmentThreadDetails.pendingRequestsAtom,
});
export const threadActiveAgentCountAtom = createThreadActiveAgentCountAtom({
  subagentsSourceAtom: environmentThreadDetails.subagentsSourceAtom,
  descendantSubagentsAtom: environmentThreadShells.descendantSubagentsAtom,
  excludedSubagentIdsAtom: environmentThreadShells.excludedSubagentIdsAtom,
});

// Long enough for the opened screen to subscribe; its subscription keeps the thread after this.
const OPENING_THREAD_HOLD_MS = 3_000;

/**
 * Starts loading a thread being opened before its screen renders and subscribes, which
 * otherwise waits for navigation to commit.
 */
export function startOpeningEnvironmentThread(environmentId: EnvironmentId, threadId: ThreadId) {
  // A thread whose creation is still queued would load as not found and stay deleted;
  // the opened screen loads it once creation is delivered.
  const { detailRef } = selectThreadCreationDetail({
    threadRef: { environmentId, threadId },
    threadKey: scopedThreadKey(environmentId, threadId),
    queuedMessagesByThreadKey: appAtomRegistry.get(
      threadOutboxManager.queuedMessagesByThreadKeyAtom,
    ),
    outcomes: appAtomRegistry.get(pendingThreadCreationOutcomesAtom),
  });
  if (detailRef === null) return;
  const release = appAtomRegistry.mount(environmentThreads.stateAtom(environmentId, threadId));
  setTimeout(release, OPENING_THREAD_HOLD_MS);
}

/** Saves each listed thread's latest page as it stops working, whatever screen shows. */
export const installIdleThreadPages = () =>
  startIdleThreadPageSaver({
    registry: appAtomRegistry,
    threadsAtom: environmentThreadShells.liveNavigationThreadShellsAtom,
    save: ({ environmentId, threadId }) =>
      void runAtomCommand(
        appAtomRegistry,
        threadEnvironment.saveLatestPage,
        { environmentId, input: { threadId } },
        { reportFailure: false },
      ),
  });
