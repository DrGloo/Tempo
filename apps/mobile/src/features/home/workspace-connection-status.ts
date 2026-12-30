import { workspaceConnectionStatusPresentation as sharedPresentation } from "@drgloo/client-runtime/state/workspace";

import { m, type MessageResolver } from "../../i18n/messages";

import type { WorkspaceState } from "../../state/workspaceModel";

export interface WorkspaceConnectionStatusPresentation {
  readonly label: string;
  readonly showsProgress: boolean;
  /** Listed rows are checking in; the status clears by itself. */
  readonly syncing: boolean;
}

export function workspaceConnectionStatusPresentation(
  state: WorkspaceState,
  resolve: MessageResolver = m,
  syncingRows = false,
  quietSync = false,
): WorkspaceConnectionStatusPresentation | null {
  return sharedPresentation(state, resolve, syncingRows, quietSync);
}
