import { type ModelRouting } from "@drgloo/contracts/autoRouting";

import type { DraftSessionState } from "../../composerDraftStore";

/**
 * The routing the composer's next turn runs under. A new-thread draft follows the project's
 * default until the user picks, then keeps that pick; a thread carries its own.
 */
export function resolveComposerModelRouting(input: {
  readonly isLocalDraftThread: boolean;
  /** False once the host is known not to understand `modelRouting`. */
  readonly autoModeSupported: boolean;
  readonly draftThread: Pick<DraftSessionState, "modelRouting"> | null | undefined;
  readonly threadModelRouting: ModelRouting | null | undefined;
  readonly projectDefaultModelRouting: ModelRouting | null | undefined;
  /** Auto is one model, never part of a multi-model send. */
  readonly multipleModelsSelected?: boolean;
  /** A picked model the thread has not taken yet leaves Auto when it does. */
  readonly pendingModelPick?: boolean;
}): ModelRouting | null {
  if (!input.autoModeSupported || input.multipleModelsSelected) return null;
  if (!input.isLocalDraftThread) {
    return input.pendingModelPick ? null : (input.threadModelRouting ?? null);
  }
  const picked = input.draftThread?.modelRouting;
  return picked !== undefined ? picked : (input.projectDefaultModelRouting ?? null);
}
