import type {
  DisabledSkills,
  DisabledSkillsProjectOverride,
  McpServerConfig,
  McpServerProjectOverrides,
  McpServers,
} from "@drgloo/contracts/agentTools";
import type { ProjectId } from "@drgloo/contracts/baseSchemas";
import type { ThreadEnvMode } from "@drgloo/contracts/environment";
import type { ModelRouting } from "@drgloo/contracts/autoRouting";
import type { ModelSelection } from "@drgloo/contracts/modelSelection";
import type { ServerProvider } from "@drgloo/contracts/server";
import {
  PROJECT_SCOPED_SERVER_SETTING_KEYS,
  resolveProjectProviderInstanceEnabled,
  resolveTextGenerationSelectionEnabled,
  type ProjectScopedServerSettingKey,
  type ProjectSettingsOverrides,
  type ServerSettings,
  type WorktreeCleanupRules,
} from "@drgloo/contracts/settings";
import {
  PROJECT_FILE_BACKED_SETTINGS,
  type ProjectFileBackedSettingKey,
  type ResolvedServerSettings,
  type TempoProjectFile,
} from "@drgloo/contracts/tempoProjectFile";
import { readCustomModelEntries } from "./model.ts";
import { isWindowsAbsolutePath, normalizeProjectPathForComparison } from "./path.ts";
import { fallbackTextGenerationModelSelection } from "./serverSettings.ts";
import { resolveNewThreadModelSelection } from "./usageLimits.ts";

export type ProjectSettingSource = "environment" | "project" | "tempo.json";

export type ProjectSettingSources = Readonly<
  Record<ProjectScopedServerSettingKey, ProjectSettingSource>
>;

export interface ResolvedProjectSettings<Settings extends ServerSettings = ServerSettings> {
  readonly settings: Settings;
  readonly sources: ProjectSettingSources;
  readonly overrides: ProjectSettingsOverrides;
}

const EMPTY_OVERRIDES: ProjectSettingsOverrides = {};

const ENVIRONMENT_SOURCES: ProjectSettingSources = Object.fromEntries(
  PROJECT_SCOPED_SERVER_SETTING_KEYS.map((key) => [key, "environment"]),
) as Record<ProjectScopedServerSettingKey, ProjectSettingSource>;

export function hasProjectSettingsOverrides(
  settings: Pick<ServerSettings, "projectSettingsOverrides">,
): boolean {
  for (const entry of Object.values(settings.projectSettingsOverrides)) {
    // Forward-compatible decoding can leave a present undefined, which is not an override.
    if (Object.values(entry).some((value) => value !== undefined)) return true;
  }
  return false;
}

/** Legacy aggregate fields apply only until folded into overrides, so stale values cannot undo later resets. */
export interface LegacyProjectSettingsFields {
  readonly defaultModelSelection?: ModelSelection | null | undefined;
  readonly defaultThreadEnvMode?: ThreadEnvMode | null | undefined;
}

export function resolveProjectSettings(
  settings: ServerSettings,
  projectId: ProjectId | null,
  project?: LegacyProjectSettingsFields | null,
): ResolvedProjectSettings;
export function resolveProjectSettings(
  settings: ServerSettings,
  projectId: ProjectId | null,
  project: LegacyProjectSettingsFields | null | undefined,
  projectFile: TempoProjectFile | null,
): ResolvedProjectSettings<ResolvedServerSettings>;
export function resolveProjectSettings(
  settings: ServerSettings,
  projectId: ProjectId | null,
  project?: LegacyProjectSettingsFields | null,
  projectFile?: TempoProjectFile | null,
): ResolvedProjectSettings {
  const resolved = resolveProjectOverrides(settings, projectId, project);
  return projectFile === undefined ? resolved : applyProjectFile(resolved, projectFile);
}

function applyProjectFile(
  resolved: ResolvedProjectSettings,
  projectFile: TempoProjectFile | null,
): ResolvedProjectSettings {
  let effective: Record<string, unknown> | null = null;
  let sources: Record<ProjectScopedServerSettingKey, ProjectSettingSource> | null = null;
  for (const key of Object.keys(PROJECT_FILE_BACKED_SETTINGS) as ProjectFileBackedSettingKey[]) {
    if (resolved.settings[key] !== null) continue;
    const { value, source } = resolveProjectFileBackedSetting(key, null, projectFile);
    effective ??= { ...resolved.settings };
    sources ??= { ...resolved.sources };
    effective[key] = value;
    sources[key] = source;
  }
  return effective === null || sources === null
    ? resolved
    : { ...resolved, settings: effective as ServerSettings, sources };
}

export function resolveProjectFileBackedSetting<K extends ProjectFileBackedSettingKey>(
  key: K,
  setting: ServerSettings[K],
  projectFile: TempoProjectFile | null,
): { value: ResolvedServerSettings[K]; source: ProjectSettingSource } {
  if (setting !== null) {
    return { value: setting as ResolvedServerSettings[K], source: "environment" };
  }
  const { field, builtIn } = PROJECT_FILE_BACKED_SETTINGS[key];
  const fromFile = projectFile?.[field] as ResolvedServerSettings[K] | undefined;
  return fromFile === undefined
    ? { value: builtIn as ResolvedServerSettings[K], source: "environment" }
    : { value: fromFile, source: "tempo.json" };
}

function resolveProjectOverrides(
  settings: ServerSettings,
  projectId: ProjectId | null,
  project?: LegacyProjectSettingsFields | null,
): ResolvedProjectSettings {
  const stored = projectId === null ? undefined : settings.projectSettingsOverrides[projectId];
  const overrides: ProjectSettingsOverrides =
    project == null || settings.projectSettingsFolded
      ? (stored ?? EMPTY_OVERRIDES)
      : {
          ...(project.defaultModelSelection != null
            ? { defaultModelSelection: project.defaultModelSelection }
            : {}),
          ...(project.defaultThreadEnvMode != null
            ? { defaultThreadEnvMode: project.defaultThreadEnvMode }
            : {}),
          ...stored,
        };
  if (Object.keys(overrides).length === 0) {
    return { settings, sources: ENVIRONMENT_SOURCES, overrides: EMPTY_OVERRIDES };
  }
  const sources: Record<ProjectScopedServerSettingKey, ProjectSettingSource> = {
    ...ENVIRONMENT_SOURCES,
  };
  const effective: Record<string, unknown> = { ...settings };
  for (const key of PROJECT_SCOPED_SERVER_SETTING_KEYS) {
    if (!Object.hasOwn(overrides, key)) continue;
    const value = overrides[key];
    // Forward-compatible decoding can leave a present undefined, which is not an override.
    if (value === undefined) continue;
    // Sparse per-name overrides: the project adds to and switches the
    // environment's entries instead of replacing the whole value, so a server
    // or skill added to the environment later still reaches the project.
    if (key === "mcpServers") {
      effective[key] = mergeProjectMcpServers(settings.mcpServers, overrides.mcpServers);
      sources[key] = "project";
      continue;
    }
    if (key === "disabledSkills") {
      effective[key] = mergeProjectDisabledSkills(
        settings.disabledSkills,
        overrides.disabledSkills,
      );
      sources[key] = "project";
      continue;
    }
    if (
      (key === "textGenerationModelSelection" ||
        key === "sourceControlWriterModelSelection" ||
        key === "reviewGuideModelSelection" ||
        key === "defaultModelSelection") &&
      value !== undefined &&
      value !== null &&
      !(
        key === "textGenerationModelSelection" || key === "sourceControlWriterModelSelection"
          ? resolveTextGenerationSelectionEnabled
          : resolveProjectProviderInstanceEnabled
      )(settings, projectId, (value as ModelSelection).instanceId)
    ) {
      continue;
    }
    // Clients resolve a hidden model to the catalog's first visible one, so a
    // hidden project default would silently pick a model nobody chose.
    // Custom models stay visible even when listed as hidden, as in the clients.
    if (key === "defaultModelSelection" && value !== null) {
      const { instanceId, model } = value as ModelSelection;
      const config = settings.providerInstances[instanceId]?.config as
        | { customModels?: unknown }
        | undefined;
      if (
        settings.providerModelPreferences?.[instanceId]?.hiddenModels?.includes(model) &&
        !readCustomModelEntries(config?.customModels).some((entry) => entry.slug === model)
      ) {
        continue;
      }
    }
    effective[key] = value;
    sources[key] = "project";
  }
  // Model and routing are one setting: a project that sets either decides both, so a project
  // model under a server Auto default starts manual threads.
  if (sources.defaultModelSelection === "project" && sources.defaultModelRouting !== "project") {
    effective.defaultModelRouting = null;
  }
  if (sources.defaultModelSelection === "project" || sources.defaultModelRouting === "project") {
    sources.defaultModelSelection = "project";
    sources.defaultModelRouting = "project";
  }
  const textGeneration = effective.textGenerationModelSelection as ModelSelection;
  if (!resolveTextGenerationSelectionEnabled(settings, projectId, textGeneration.instanceId)) {
    const fallback = fallbackTextGenerationModelSelection(
      settings.providerInstances,
      (instanceId) => resolveProjectProviderInstanceEnabled(settings, projectId, instanceId),
      { defaultModelSelection: effective.defaultModelSelection as ModelSelection | null },
    );
    if (fallback !== null) effective.textGenerationModelSelection = fallback;
  }
  return { settings: effective as ServerSettings, sources, overrides };
}

/**
 * The environment's servers with a project's entries applied by name: an
 * entry with a transport adds or replaces a server, one without only switches
 * the inherited server. A switch for a server the environment no longer has
 * is dropped.
 */
function mergeProjectMcpServers(
  environment: McpServers,
  project: McpServerProjectOverrides | undefined,
): McpServers {
  if (project === undefined) return environment;
  const merged: Record<string, McpServerConfig> = { ...environment };
  for (const [name, entry] of Object.entries(project)) {
    if (entry.transport !== undefined) {
      merged[name] = { enabled: entry.enabled, transport: entry.transport };
      continue;
    }
    const inherited = Object.hasOwn(environment, name) ? environment[name] : undefined;
    if (inherited !== undefined) merged[name] = { ...inherited, enabled: entry.enabled };
  }
  return merged as McpServers;
}

/**
 * The environment's disabled skills with a project's per-name switches
 * applied. Names match ignoring case, as agents and the composer match them.
 */
export function mergeProjectDisabledSkills(
  environment: DisabledSkills,
  project: DisabledSkillsProjectOverride | undefined,
): DisabledSkills {
  if (project === undefined) return environment;
  const disabled = new Map(environment.map((name) => [name.toLowerCase(), name]));
  for (const [name, off] of Object.entries(project)) {
    if (off) disabled.set(name.toLowerCase(), disabled.get(name.toLowerCase()) ?? name);
    else disabled.delete(name.toLowerCase());
  }
  return [...disabled.values()].sort();
}

/** New name-only projects use their checkout until the first thread, even when the default is worktree. */
export function resolveNewThreadEnvMode(input: {
  readonly projectSettings: ResolvedProjectSettings<ResolvedServerSettings>;
  readonly workspaceRoot: string | null;
  readonly newProjectsRoot: string | null | undefined;
  readonly projectHasThreads: boolean;
}): ThreadEnvMode {
  const configured = input.projectSettings.settings.defaultThreadEnvMode;
  if (
    configured === "local" ||
    input.projectHasThreads ||
    input.projectSettings.sources.defaultThreadEnvMode !== "environment" ||
    input.workspaceRoot === null ||
    input.newProjectsRoot == null
  ) {
    return configured;
  }
  const root = normalizeProjectPathForComparison(input.newProjectsRoot);
  const folder = normalizeProjectPathForComparison(input.workspaceRoot);
  const separator = isWindowsAbsolutePath(root) ? "\\" : "/";
  const prefix = root.endsWith(separator) ? root : `${root}${separator}`;
  const isNewProjectFolder =
    folder.startsWith(prefix) &&
    folder.length > prefix.length &&
    !folder.slice(prefix.length).includes(separator);
  return isNewProjectFolder ? "local" : configured;
}

/** Worktree mode needs a repository: the project folder, or a folder the project tracks. */
export function resolveSendEnvMode(input: {
  readonly requestedEnvMode: ThreadEnvMode;
  readonly isGitRepo: boolean;
  readonly tracksGitRepositories?: boolean;
}): ThreadEnvMode {
  return input.isGitRepo || input.tracksGitRepositories === true ? input.requestedEnvMode : "local";
}

export function clearProjectSettingsOverrides(
  settings: Pick<ServerSettings, "projectSettingsOverrides">,
  projectId: ProjectId,
  keys: readonly ProjectScopedServerSettingKey[],
): ProjectSettingsOverrides | null {
  const current = settings.projectSettingsOverrides[projectId];
  if (current === undefined) return null;
  const next = { ...current };
  for (const key of keys) delete next[key];
  return Object.keys(next).length === 0 ? null : next;
}

export function resolveWorktreeCleanup(
  settings: ServerSettings,
  projectId: ProjectId | null,
): WorktreeCleanupRules {
  const policy = resolveProjectSettings(settings, projectId).settings.worktreeCleanup;
  if (policy?.mode === "custom") return policy.rules;
  if (policy?.mode === "off")
    return {
      worktreeKeepWhen: settings.storageCleanup.worktreeKeepWhen,
      worktreeAfterDays: null,
      worktreeSettledAfterDays: null,
      worktreeOnMerge: false,
      worktreeOnDelete: false,
      worktreeUnchanged: false,
    };
  const {
    worktreeKeepWhen,
    worktreeAfterDays,
    worktreeSettledAfterDays,
    worktreeOnMerge,
    worktreeOnDelete,
    worktreeUnchanged,
  } = settings.storageCleanup;
  return {
    worktreeKeepWhen,
    worktreeAfterDays,
    worktreeSettledAfterDays,
    worktreeOnMerge,
    worktreeOnDelete,
    worktreeUnchanged,
  };
}

export interface NewThreadDefaults {
  /** The configured model, or the fallback model when a manual default is out of usage. */
  readonly selection: ModelSelection | null;
  readonly routing: ModelRouting | null;
  /** A settings level chose the model or Auto, which then wins over sticky and carried picks. */
  readonly configured: boolean;
  readonly fallback: ReturnType<typeof resolveNewThreadModelSelection>["fallback"];
}

/**
 * What a new thread starts with: the most specific level that sets a model or Auto decides both,
 * and only a manual default falls back when its model is out of usage.
 */
export function resolveNewThreadDefaults(input: {
  readonly settings: ServerSettings;
  readonly projectId: ProjectId | null;
  readonly project?: LegacyProjectSettingsFields | null | undefined;
  readonly providers: readonly ServerProvider[];
  readonly now: number;
  /** `ServerConfig.autoMode`; an older host drops routing, so its threads start manual. */
  readonly autoMode: boolean;
  /** Checked for the fallback when no level sets a model, such as the first provider's default. */
  readonly unconfiguredSelection?: ModelSelection | null;
}): NewThreadDefaults {
  const { settings } = resolveProjectSettings(input.settings, input.projectId, input.project);
  const configuredSelection = settings.defaultModelSelection;
  const routing = input.autoMode ? settings.defaultModelRouting : null;
  const configured = configuredSelection !== null || routing !== null;
  if (routing !== null) {
    return { selection: configuredSelection, routing, configured, fallback: null };
  }
  const resolution = resolveNewThreadModelSelection({
    defaultSelection: configuredSelection ?? input.unconfiguredSelection ?? null,
    fallbackSelection: settings.fallbackModelSelection,
    providers: input.providers,
    settings: input.settings,
    projectId: input.projectId,
    now: input.now,
  });
  return {
    selection: resolution.fallback ? resolution.selection : configuredSelection,
    routing: null,
    configured,
    fallback: resolution.fallback,
  };
}
