import { resolveFilesystemReadAccess } from "@drgloo/client-runtime/state/filesystem";
import { isScratchProject } from "@drgloo/client-runtime/state/projects";
import type { EnvironmentProject } from "@drgloo/client-runtime/state/shell";
import type { ProjectReadFileResult } from "@drgloo/contracts/project";
import { DEFAULT_SERVER_SETTINGS } from "@drgloo/contracts/settings";
import { TEMPO_PROJECT_FILE_NAME } from "@drgloo/contracts/tempoProjectFile";
import { resolveNewThreadEnvMode, resolveProjectSettings } from "@drgloo/shared/projectSettings";
import { parseTempoProjectFile } from "@drgloo/shared/tempoProjectFile";

import { useMessages } from "gt-react-native";

import { useEnvironmentServerConfig } from "../../state/entities";
import { useEnvironmentConnection } from "../../state/presentation";
import { useProjectHasThreads } from "../../state/project-has-threads";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import { environmentSession } from "../../state/session";

/**
 * A project's new-task defaults: server settings merged with its tempo.json, from shared atoms. The
 * new-task flow and the home pending-drafts list both read the default workspace mode here, so a
 * draft that never picked one shows what it sends. Without `load`, nothing is requested yet.
 */
export function useNewTaskProjectDefaults(project: EnvironmentProject | null, load = true) {
  const m = useMessages();
  const serverConfig = useEnvironmentServerConfig(project?.environmentId ?? null);
  const isScratch =
    project !== null && isScratchProject(project, serverConfig?.scratchWorkspaceRoot);
  const hasWorkspace = project !== null && project.workspaceRoot !== "";
  const fileAccessSession = useEnvironmentQuery(
    hasWorkspace && load ? environmentSession.sessionStateAtom(project.environmentId) : null,
  );
  const fileEnvironment = useEnvironmentConnection(project?.environmentId ?? null);
  const fileAccess = resolveFilesystemReadAccess(
    {
      isCatalogReady: fileEnvironment.isReady,
      connection: fileEnvironment.connection,
      session: fileAccessSession.data,
      sessionError: fileAccessSession.error,
    },
    m,
  );
  const fileAccessPending = hasWorkspace && fileAccess.isPending;
  const tempoProjectFileQuery = useEnvironmentQuery(
    fileAccess.canReadFiles && hasWorkspace
      ? projectEnvironment.readFile({
          environmentId: project.environmentId,
          input: {
            cwd: project.workspaceRoot,
            relativePath: TEMPO_PROJECT_FILE_NAME,
            allowMissing: true,
          },
        })
      : null,
  );
  const tempoProjectFileData = tempoProjectFileQuery.data as ProjectReadFileResult | null;
  const tempoProjectFile =
    tempoProjectFileData === null ||
    tempoProjectFileData.exists === false ||
    tempoProjectFileData.truncated
      ? null
      : parseTempoProjectFile(tempoProjectFileData.contents);
  const projectSettings = resolveProjectSettings(
    serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS,
    project?.id ?? null,
    project,
    tempoProjectFile,
  );
  const projectHasThreads = useProjectHasThreads(project);
  const defaultWorkspaceMode = isScratch
    ? "local"
    : resolveNewThreadEnvMode({
        projectSettings,
        workspaceRoot: project?.workspaceRoot ?? null,
        newProjectsRoot: serverConfig?.newProjectsRoot,
        projectHasThreads,
      });
  // While tempo.json loads, the environment default is provisional; tempo.json may replace it.
  const defaultWorkspaceModeSettled =
    projectSettings.sources.defaultThreadEnvMode !== "environment" ||
    (!tempoProjectFileQuery.isPending && !fileAccessPending);
  const retryFailedProjectFile = () => {
    if (tempoProjectFileQuery.error !== null && !tempoProjectFileQuery.isPending) {
      tempoProjectFileQuery.refresh();
    }
  };
  return {
    serverConfig,
    isScratch,
    projectSettings,
    defaultWorkspaceMode,
    defaultWorkspaceModeSettled,
    retryFailedProjectFile,
  };
}
