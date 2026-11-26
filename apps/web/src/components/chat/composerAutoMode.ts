import type { ModelRouting } from "@drgloo/contracts";

import type { DraftSessionState } from "../../composerDraftStore";

/**
 * The routing the composer's next turn runs under. A new-thread draft follows the project's
 * default until the user picks, then keeps that pick; a thread carries its own.
 */
export function resolveComposerModelRouting(input: {
  readonly isLocalDraftThread: boolean;
  readonly draftThread: Pick<DraftSessionState, "modelRouting"> | null | undefined;
  readonly threadModelRouting: ModelRouting | null | undefined;
  readonly projectDefaultModelRouting: ModelRouting | null | undefined;
}): ModelRouting | null {
  if (!input.isLocalDraftThread) return input.threadModelRouting ?? null;
  const picked = input.draftThread?.modelRouting;
  return picked !== undefined ? picked : (input.projectDefaultModelRouting ?? null);
}
