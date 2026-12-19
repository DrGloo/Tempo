import { deriveHomeEmptyState as deriveSharedHomeEmptyState } from "@drgloo/client-runtime/state/workspace";

import { m, type MessageResolver } from "../../i18n/messages";
import { type WorkspaceState } from "../../state/workspaceModel";

export interface HomeEmptyState {
  readonly title: string;
  readonly detail: string;
  readonly loading: boolean;
  readonly showsAddEnvironment: boolean;
}

export function deriveHomeEmptyState(
  catalogState: WorkspaceState,
  projectCount: number,
  resolve: MessageResolver = m,
): HomeEmptyState {
  return deriveSharedHomeEmptyState(catalogState, projectCount, resolve);
}
