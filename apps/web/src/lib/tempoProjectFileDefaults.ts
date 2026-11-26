import {
  TEMPO_PROJECT_FILE_NAME,
  type EnvironmentId,
  type ProjectReadFileResult,
  type TempoProjectFile,
} from "@drgloo/contracts";
import { parseTempoProjectFile } from "@drgloo/shared/tempoProjectFile";
import { executeAtomQuery } from "@drgloo/client-runtime/state/runtime";
import { AsyncResult } from "effect/reactivity";

import {
  getProjectFileQueryAtom,
  resolveProjectFileQueryData,
} from "~/components/files/projectFilesQueryState";
import { appAtomRegistry } from "~/rpc/atomRegistry";

function toTempoProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  result: ProjectReadFileResult | null,
): TempoProjectFile | null {
  const data = resolveProjectFileQueryData(
    environmentId,
    workspaceRoot,
    TEMPO_PROJECT_FILE_NAME,
    result,
  );
  if (data === null || data.exists === false || data.truncated) return null;
  return parseTempoProjectFile(data.contents);
}

export async function readTempoProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  signal?: AbortSignal,
): Promise<TempoProjectFile | null> {
  const result = await executeAtomQuery(
    appAtomRegistry,
    getProjectFileQueryAtom(environmentId, workspaceRoot, TEMPO_PROJECT_FILE_NAME),
    { reportDefect: false, reportFailure: false, signal },
  );
  return toTempoProjectFile(
    environmentId,
    workspaceRoot,
    result._tag === "Success" ? result.value : null,
  );
}

/** The project's tempo.json from an earlier read, or `undefined` when none has loaded yet. */
export function peekTempoProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
): TempoProjectFile | null | undefined {
  const result = appAtomRegistry.get(
    getProjectFileQueryAtom(environmentId, workspaceRoot, TEMPO_PROJECT_FILE_NAME),
  );
  return AsyncResult.isSuccess(result)
    ? toTempoProjectFile(environmentId, workspaceRoot, result.value)
    : undefined;
}
