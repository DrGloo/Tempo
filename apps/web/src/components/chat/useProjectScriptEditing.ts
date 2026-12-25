import { useMessages, msg } from "gt-react";
import { thrownErrorMessage } from "@drgloo/client-runtime/errors";

import { AuthSettingsWriteScope, EnvironmentAuthorizationError } from "@drgloo/contracts/auth";
import type { ProjectId, EnvironmentId } from "@drgloo/contracts/baseSchemas";
import type { KeybindingCommand } from "@drgloo/contracts/keybindings";
import type { ProjectScript } from "@drgloo/contracts/project";
import type { ServerSettings } from "@drgloo/contracts/settings";
import { scopedProjectKey, scopeProjectRef } from "@drgloo/client-runtime/environment";
import {
  createAtomCommandScheduler,
  isAtomCommandInterrupted,
  mapAtomCommandResult,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@drgloo/client-runtime/state/runtime";
import type { EnvironmentProject } from "@drgloo/client-runtime/state/shell";
import { resolveProjectScripts } from "@drgloo/shared/projectScripts";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Effect from "effect/Effect";
import { useStableCallback } from "../../hooks/useStableCallback";
import {
  decodeProjectScriptKeybindingRule,
  keybindingValueForCommand,
} from "../../lib/projectScriptKeybindings";
import {
  buildProjectScript,
  commandForProjectScript,
  hasMatchingProjectScript,
  nextProjectScriptId,
  projectScriptIdFromCommand,
  releaseClaimedRoles,
} from "../../projectScripts";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { useProjects } from "../../state/entities";
import { type NewProjectScriptInput } from "../ProjectScriptsControl";
import { stackedThreadToast, toastManager } from "../ui/toast";

// One edit at a time per project, so each one builds on the list the one before it saved.
const projectScriptEdits = createAtomCommandScheduler();

type ProjectScriptEdit = (
  projectId: ProjectId,
  settings: ServerSettings,
  scripts: ReadonlyArray<ProjectScript>,
) => Promise<AtomCommandResult<void, unknown>>;

/** Write script settings before reconciling shortcuts in environment keybindings. */
export function useProjectScriptEditing(input: {
  readonly environmentId: EnvironmentId;
  readonly project: EnvironmentProject | null;
}) {
  const m = useMessages();
  const { environmentId, project } = input;
  const allProjects = useProjects();
  const updateProjectScriptSettings = useAtomCommand(serverEnvironment.updateSettings, {
    reportFailure: false,
  });
  const upsertKeybinding = useAtomCommand(serverEnvironment.upsertKeybinding, {
    reportFailure: false,
  });
  const removeKeybinding = useAtomCommand(serverEnvironment.removeKeybinding, {
    reportFailure: false,
  });
  const persistProjectScripts = async (input: {
    projectId: ProjectId;
    settings: ServerSettings;
    previousScripts: ReadonlyArray<ProjectScript>;
    nextScripts: ReadonlyArray<ProjectScript>;
    keybinding: NewProjectScriptInput["keybinding"];
    keybindingCommand: KeybindingCommand | null;
  }): Promise<AtomCommandResult<void, unknown>> => {
    const { settings } = input;
    const serverConfig = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
    const previousKeybinding = keybindingValueForCommand(
      serverConfig?.keybindings ?? [],
      input.keybindingCommand,
    );
    const isDeletingScript = !input.nextScripts.some(
      (script) => commandForProjectScript(script.id) === input.keybindingCommand,
    );
    const changesKeybinding =
      input.keybinding !== undefined &&
      (input.keybinding?.trim() || null) !== previousKeybinding &&
      (!isDeletingScript || readEnvironmentScope(environmentId, AuthSettingsWriteScope));
    if (changesKeybinding && !readEnvironmentScope(environmentId, AuthSettingsWriteScope)) {
      return AsyncResult.failure(
        Cause.fail(
          new EnvironmentAuthorizationError({
            requiredScope: AuthSettingsWriteScope,
            message: m(msg("This connection cannot change keyboard shortcuts.")),
          }),
        ),
      );
    }
    const keybindingRule = changesKeybinding
      ? decodeProjectScriptKeybindingRule({
          keybinding: input.keybinding,
          command: input.keybindingCommand,
        })
      : null;
    const updateResult = mapAtomCommandResult(
      await updateProjectScriptSettings({
        environmentId,
        input: {
          patch:
            serverConfig?.environment.capabilities.projectSettingsOverrides === true
              ? {
                  projectSettingsOverrides: {
                    [input.projectId]: {
                      ...settings.projectSettingsOverrides[input.projectId],
                      defaultProjectScripts: input.nextScripts,
                    },
                  },
                }
              : {
                  projectScriptOverrides: {
                    [input.projectId]: input.nextScripts,
                  },
                },
        },
      }),
      () => undefined,
    );
    if (updateResult._tag === "Failure") {
      return updateResult;
    }

    if (!changesKeybinding) return updateResult;
    if (!readEnvironmentScope(environmentId, AuthSettingsWriteScope)) {
      return AsyncResult.failure(
        Cause.fail(
          new EnvironmentAuthorizationError({
            requiredScope: AuthSettingsWriteScope,
            message: isDeletingScript
              ? m(
                  msg(
                    "The script was deleted, but its keyboard shortcut could not be removed because permission changed.",
                  ),
                )
              : m(
                  msg(
                    "The script was saved, but this connection can no longer change keyboard shortcuts.",
                  ),
                ),
          }),
        ),
      );
    }

    const scriptId = input.keybindingCommand
      ? projectScriptIdFromCommand(input.keybindingCommand)
      : null;
    if (!keybindingRule && !input.previousScripts.some((script) => script.id === scriptId)) {
      return updateResult;
    }
    const retainedElsewhere =
      !input.nextScripts.some((script) => script.id === scriptId) &&
      (settings.defaultProjectScripts.some((script) => script.id === scriptId) ||
        Object.entries(settings.projectSettingsOverrides).some(
          ([projectId, entry]) =>
            projectId !== input.projectId &&
            entry.defaultProjectScripts?.some((script) => script.id === scriptId),
        ) ||
        allProjects.some(
          (other) =>
            other.environmentId === environmentId &&
            other.id !== input.projectId &&
            resolveProjectScripts(settings, other).some((script) => script.id === scriptId),
        ));
    if (!keybindingRule && retainedElsewhere) return updateResult;

    const previousRules = (serverConfig?.keybindings ?? []).flatMap((binding) => {
      if (binding.command !== input.keybindingCommand || binding.whenAst) return [];
      const previous = decodeProjectScriptKeybindingRule({
        keybinding: keybindingValueForCommand([binding], input.keybindingCommand),
        command: input.keybindingCommand,
      });
      return previous ? [previous] : [];
    });
    const previous = previousRules.at(-1);
    for (const rule of keybindingRule ? previousRules.slice(0, -1) : previousRules) {
      const result = await removeKeybinding({ environmentId, input: rule });
      if (result._tag === "Failure") return mapAtomCommandResult(result, () => undefined);
    }
    return keybindingRule
      ? mapAtomCommandResult(
          await upsertKeybinding({
            environmentId,
            input:
              previous && previous.key !== keybindingRule.key
                ? { ...keybindingRule, replace: previous }
                : keybindingRule,
          }),
          () => undefined,
        )
      : updateResult;
  };
  // The settings are read when the edit runs: the list a render saw misses a save still in flight.
  const editProjectScripts = async (
    edit: ProjectScriptEdit,
  ): Promise<AtomCommandResult<void, unknown>> => {
    if (!project) {
      return AsyncResult.success(undefined);
    }
    const projectRef = scopeProjectRef(environmentId, project.id);
    const runEdit = async (): Promise<AtomCommandResult<void, unknown>> => {
      // Settings live on the config stream; Tempo has no separate readSettings RPC here.
      const settings = appAtomRegistry.get(serverEnvironment.settingsValueAtom(environmentId));
      if (settings === null) {
        return AsyncResult.failure(
          Cause.fail(new Error(m(msg("Could not read project settings.")))),
        );
      }
      return edit(project.id, settings, resolveProjectScripts(settings, project));
    };
    return Effect.runPromise(
      projectScriptEdits.schedule(
        appAtomRegistry,
        { mode: "serial", key: scopedProjectKey },
        projectRef,
        Effect.promise(runEdit),
      ),
    );
  };
  const addProjectScript =
    (input: NewProjectScriptInput): ProjectScriptEdit =>
    (projectId, settings, scripts) => {
      const nextId = nextProjectScriptId(
        input.name,
        scripts.map((script) => script.id),
      );
      const nextScript = buildProjectScript(nextId, input);
      const nextScripts = [
        ...scripts.map((script) => releaseClaimedRoles(script, input)),
        nextScript,
      ];
      return persistProjectScripts({
        projectId,
        settings,
        previousScripts: scripts,
        nextScripts,
        keybinding: input.keybinding,
        keybindingCommand: commandForProjectScript(nextId),
      });
    };
  const saveProjectScript = (input: NewProjectScriptInput) =>
    editProjectScripts(addProjectScript(input));
  // A shared action picked again while its first import saves is already in the list.
  const importProjectScript = (input: NewProjectScriptInput) => {
    const add = addProjectScript(input);
    return editProjectScripts((projectId, settings, scripts) =>
      hasMatchingProjectScript(scripts, input)
        ? Promise.resolve(AsyncResult.success(undefined))
        : add(projectId, settings, scripts),
    );
  };
  const updateProjectScript = (scriptId: string, input: NewProjectScriptInput) =>
    editProjectScripts((projectId, settings, scripts) => {
      const existingScript = scripts.find((script) => script.id === scriptId);
      if (!existingScript) {
        return Promise.resolve(
          AsyncResult.failure(Cause.fail(new Error(m(msg("Script not found."))))),
        );
      }
      const updatedScript = buildProjectScript(existingScript.id, input);
      const nextScripts = scripts.map((script) =>
        script.id === scriptId ? updatedScript : releaseClaimedRoles(script, input),
      );
      return persistProjectScripts({
        projectId,
        settings,
        previousScripts: scripts,
        nextScripts,
        keybinding: input.keybinding,
        keybindingCommand: commandForProjectScript(scriptId),
      });
    });
  const deleteProjectScript = async (
    scriptId: string,
  ): Promise<AtomCommandResult<void, unknown>> => {
    let deletedName: string | undefined;
    const result = await editProjectScripts((projectId, settings, scripts) => {
      deletedName = scripts.find((script) => script.id === scriptId)?.name;
      return persistProjectScripts({
        projectId,
        settings,
        previousScripts: scripts,
        nextScripts: scripts.filter((script) => script.id !== scriptId),
        keybinding: null,
        keybindingCommand: commandForProjectScript(scriptId),
      });
    });
    if (result._tag === "Success") {
      toastManager.add({
        type: "success",
        title: m(
          msg('Deleted action "{name}"', {
            name:
              deletedName ?? m(msg("Unknown", { $context: "fallback name of a deleted action" })),
          }),
        ),
      });
    } else if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Could not delete action")),
          description: thrownErrorMessage(error, m) ?? m(msg("An unexpected error occurred.")),
        }),
      );
    }
    return result;
  };
  return {
    saveProjectScript: useStableCallback(saveProjectScript),
    importProjectScript: useStableCallback(importProjectScript),
    updateProjectScript: useStableCallback(updateProjectScript),
    deleteProjectScript: useStableCallback(deleteProjectScript),
  };
}
