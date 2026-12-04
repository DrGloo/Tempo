import { scopedThreadKey } from "@drgloo/client-runtime/environment";
import type { ScopedThreadRef } from "@drgloo/contracts";
import { Atom } from "effect/reactivity";

import { registerThreadOverlay } from "../components/chat/threadOverlayRetention";
import { appAtomRegistry } from "../rpc/atomRegistry";

/**
 * Which thread has the "Continue on another machine" dialog open. The thread menu and the
 * command palette both close as their command runs, so the root renders the dialog once.
 */
export const threadHandoffDialogThreadAtom = Atom.make<ScopedThreadRef | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("thread-handoff:dialog-thread"),
);

registerThreadOverlay((threadKey) => {
  const current = appAtomRegistry.get(threadHandoffDialogThreadAtom);
  if (current !== null && scopedThreadKey(current) !== threadKey) {
    appAtomRegistry.set(threadHandoffDialogThreadAtom, null);
  }
});

export function openThreadHandoffDialog(threadRef: ScopedThreadRef): void {
  appAtomRegistry.set(threadHandoffDialogThreadAtom, threadRef);
}
