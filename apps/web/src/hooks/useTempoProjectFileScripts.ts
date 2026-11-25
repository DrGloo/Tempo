import {
  TEMPO_PROJECT_FILE_NAME,
  type EnvironmentId,
  type TempoProjectFile,
  type TempoProjectFileScript,
} from "@drgloo/contracts";
import { parseTempoProjectFile } from "@drgloo/shared/tempoProjectFile";

import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";

const NO_SCRIPTS: ReadonlyArray<TempoProjectFileScript> = [];

export interface TempoProjectFileState {
  status: "loading" | "missing" | "invalid" | "valid";
  file: TempoProjectFile | null;
  scripts: ReadonlyArray<TempoProjectFileScript>;
}

export function useTempoProjectFileState(
  environmentId: EnvironmentId,
  cwd: string | null,
): TempoProjectFileState {
  const query = useProjectFileQuery(
    environmentId,
    cwd ?? "",
    TEMPO_PROJECT_FILE_NAME,
    cwd !== null,
  );
  const contents = query.data && !query.data.truncated ? query.data.contents : null;
  const isPending = query.isPending;
  if (contents === null) {
    return {
      status: isPending ? "loading" : "missing",
      file: null,
      scripts: NO_SCRIPTS,
    } as const;
  }
  const file = parseTempoProjectFile(contents);
  if (file === null) {
    return { status: "invalid", file: null, scripts: NO_SCRIPTS } as const;
  }
  return { status: "valid", file, scripts: file.scripts ?? NO_SCRIPTS } as const;
}

export function useTempoProjectFileScripts(
  environmentId: EnvironmentId,
  cwd: string | null,
): ReadonlyArray<TempoProjectFileScript> {
  return useTempoProjectFileState(environmentId, cwd).scripts;
}
