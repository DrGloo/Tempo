import {
  AUTO_MODEL_ROUTING,
  isAutoModelRouting,
  previewAutoLeadRoute,
} from "@drgloo/client-runtime/auto-mode";
import { resolveProviderInstanceDisplayName } from "@drgloo/client-runtime/state/provider-instance-display";
import { type AutoRouteBlockedResult, type ModelRouting } from "@drgloo/contracts/autoRouting";
import { type ProjectId } from "@drgloo/contracts/baseSchemas";
import { type ModelSelection } from "@drgloo/contracts/modelSelection";
import { type OrchestrationV2Run } from "@drgloo/contracts/orchestrationV2";
import { type ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { type ServerConfig, type ServerProvider } from "@drgloo/contracts/server";
import { AUTO_ROUTING_FILTER_REASON_COPY } from "@drgloo/shared/autoRoutingCopy";
import type { NewThreadDefaults } from "@drgloo/shared/projectSettings";
import { msg } from "gt-react-native";

import { m, type MessageResolver } from "../i18n/messages";

export const AUTO_MODEL_LABEL = msg("Auto", {
  $context: "model picker choice that lets Tempo pick the model",
});

/** Whether the host understands `modelRouting`; null until its config has loaded. */
export function autoModeSupport(config: Pick<ServerConfig, "autoMode"> | null | undefined) {
  return config ? config.autoMode === true : null;
}

/**
 * The routing a new-task draft runs under: its own pick, else the settings level that set a model
 * or Auto, else the last pick. A draft holding a model without a routing pick predates Auto and
 * stays manual.
 */
export function resolveDraftModelRouting(input: {
  readonly draftRouting: ModelRouting | null | undefined;
  readonly draftHasModelPick: boolean;
  readonly defaults: Pick<NewThreadDefaults, "routing" | "configured"> | null;
  readonly stickyRouting: ModelRouting | null;
}): ModelRouting | null {
  if (input.draftRouting !== undefined) return input.draftRouting;
  if (input.draftHasModelPick) return null;
  if (input.defaults?.configured) return input.defaults.routing;
  return input.stickyRouting;
}

/** The model a new Auto thread would run on now; null while snapshots load or nothing can run. */
export function previewAutoLeadSelection(input: {
  readonly config: Pick<ServerConfig, "providers" | "settings"> | null | undefined;
  readonly projectId: ProjectId | null;
  readonly routing: ModelRouting | null;
  readonly runtimeMode?: RuntimeMode;
}): ModelSelection | null {
  if (!input.config || input.routing === null || input.config.providers.length === 0) return null;
  const result = previewAutoLeadRoute({
    providers: input.config.providers,
    settings: input.config.settings,
    projectId: input.projectId,
    routing: input.routing,
    ...(input.runtimeMode === undefined ? {} : { runtimeMode: input.runtimeMode }),
  });
  return result.status === "selected" ? result.selection : null;
}

/**
 * The model name Auto shows beside its label. A provider-side router such as Cursor's "Auto" is
 * named with its provider so it does not read as Tempo's Auto.
 */
export function autoModelName(
  option: { readonly label: string; readonly shortName?: string; readonly providerLabel: string },
  slug: string,
  variant: "short" | "full" = "short",
): string {
  const name = variant === "short" ? (option.shortName ?? option.label) : option.label;
  const isRouterModel = slug.toLowerCase() === "auto" || name.trim().toLowerCase() === "auto";
  return isRouterModel ? `${option.providerLabel} ${name}` : name;
}

/** The name of the model Auto picked, from the picker's options; the slug when it lists none. */
export function autoModelOptionName(
  options: ReadonlyArray<{
    readonly label: string;
    readonly shortName?: string;
    readonly providerLabel: string;
    readonly selection: ModelSelection;
  }>,
  selection: ModelSelection | null,
  variant: "short" | "full" = "full",
): string | null {
  if (!selection) return null;
  const option = options.find(
    (candidate) =>
      candidate.selection.instanceId === selection.instanceId &&
      candidate.selection.model === selection.model,
  );
  return option ? autoModelName(option, selection.model, variant) : selection.model;
}

/** Whether `pick` names a different model than `current`; options such as effort do not count. */
export function isDifferentModelPick(
  pick: ModelSelection | null | undefined,
  current: ModelSelection,
): boolean {
  return pick != null && (pick.instanceId !== current.instanceId || pick.model !== current.model);
}

/** A thread that ran on its routed model keeps it; a blocked one routes again on its next send. */
function isAutoThreadResolved(
  thread: { readonly latestRun: unknown; readonly itemCount: number },
  blocked: boolean,
): boolean {
  return !blocked && (thread.latestRun !== null || thread.itemCount > 0);
}

/** The router's blocked result when the thread's latest run is an Auto dispatch that reached no provider. */
export function latestRunAutoRoutingBlocked(
  latestRunId: string | null | undefined,
  runs: ReadonlyArray<Pick<OrchestrationV2Run, "id" | "status" | "routingBlocked">>,
): AutoRouteBlockedResult | null {
  if (!latestRunId) return null;
  const run = runs.find((candidate) => candidate.id === latestRunId);
  return run?.status === "failed" ? (run.routingBlocked ?? null) : null;
}

export interface AutoRoutingBlockedProviderRow {
  readonly instanceId: ProviderInstanceId;
  readonly name: string;
  readonly reasons: ReadonlyArray<string>;
}

/** One row per provider instance, naming each distinct reason its models were left out. */
export function autoRoutingBlockedProviderRows(
  blocked: Pick<AutoRouteBlockedResult, "filtered">,
  providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "displayName" | "driver">>,
  resolve: MessageResolver = m,
): ReadonlyArray<AutoRoutingBlockedProviderRow> {
  const rows = new Map<ProviderInstanceId, { name: string; reasons: Set<string> }>();
  for (const candidate of blocked.filtered) {
    let row = rows.get(candidate.providerInstanceId);
    if (!row) {
      const provider = providers.find((entry) => entry.instanceId === candidate.providerInstanceId);
      row = {
        name: resolveProviderInstanceDisplayName({
          instanceId: candidate.providerInstanceId,
          driver: provider?.driver ?? candidate.driver,
          displayName: provider?.displayName,
        }),
        reasons: new Set(),
      };
      rows.set(candidate.providerInstanceId, row);
    }
    row.reasons.add(resolve(AUTO_ROUTING_FILTER_REASON_COPY[candidate.reason]));
  }
  return [...rows].map(([instanceId, row]) => ({
    instanceId,
    name: row.name,
    reasons: [...row.reasons],
  }));
}

export interface ThreadAutoState {
  /** The picker offers Auto: the host supports it and the thread is a lead. */
  readonly offered: boolean;
  readonly inAuto: boolean;
  readonly resolved: boolean;
  /** The model Auto runs on, or would pick for the next send; null when nothing can run. */
  readonly model: ModelSelection | null;
  readonly loading: boolean;
}

/**
 * Auto as an existing thread shows it. A model picked but not yet taken by the thread leaves Auto
 * when it is, so the thread already reads as manual.
 */
export function resolveThreadAutoState(input: {
  readonly thread: {
    readonly projectId: ProjectId;
    readonly modelSelection: ModelSelection;
    readonly modelRouting?: ModelRouting | null;
    readonly runtimeMode: RuntimeMode;
    readonly latestRun: unknown;
    readonly itemCount: number;
    readonly lineage: { readonly relationshipToParent: "fork" | "subagent" | null };
    readonly delegatedFrom?: unknown;
  };
  readonly draftModelSelection: ModelSelection | null | undefined;
  readonly config: Pick<ServerConfig, "autoMode" | "providers" | "settings"> | null | undefined;
  readonly blocked: boolean;
}): ThreadAutoState {
  const { thread } = input;
  const supported = autoModeSupport(input.config);
  const inAuto =
    supported !== false &&
    isAutoModelRouting(thread.modelRouting) &&
    !isDifferentModelPick(input.draftModelSelection, thread.modelSelection);
  const resolved = isAutoThreadResolved(thread, input.blocked);
  const loading = !resolved && (input.config?.providers.length ?? 0) === 0;
  // Auto belongs to leads: a delegated child runs exactly the model chosen for it.
  const isLead = thread.lineage.relationshipToParent !== "subagent" && thread.delegatedFrom == null;
  return {
    offered: isLead && (supported === true || inAuto),
    inAuto,
    resolved,
    model: resolved
      ? thread.modelSelection
      : previewAutoLeadSelection({
          config: input.config,
          projectId: thread.projectId,
          routing: thread.modelRouting ?? AUTO_MODEL_ROUTING,
          runtimeMode: thread.runtimeMode,
        }),
    loading,
  };
}
