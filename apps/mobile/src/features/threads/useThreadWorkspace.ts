import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@drgloo/client-runtime/state/shell";
import type { EnvironmentId } from "@drgloo/contracts";

import { projectEnvironment } from "../../state/projects";
import { environmentServerConfigsAtom } from "../../state/server";

export function useCanMoveThreadWorkspace(environmentId: EnvironmentId | null) {
  const permitted = useAtomValue(
    projectEnvironment.moveThreadWorkspace.permissionAtom(environmentId),
  );
  return useAtomValue(
    environmentServerConfigsAtom,
    (configs) =>
      permitted &&
      environmentId !== null &&
      configs.get(environmentId)?.environment.capabilities.threadWorkspaceMoves === true,
  );
}

export function missingWorkspace(_thread: EnvironmentThreadShell | null | undefined): {
  readonly path: string;
  readonly changeProject: boolean;
  readonly checking: boolean;
  readonly check: () => void;
} | null {
  return null;
}
