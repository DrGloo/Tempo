import {
  type AutoRouteModelRef,
  type AutoRouteResult,
  type AutoRoutingDemand,
  type AutoRoutingRole,
  type ModelTier,
  type OrchestrationV2AppThread,
  type OrchestrationV2Subagent,
  type ProviderInstanceId,
  type ProviderInteractionMode,
  type RuntimeMode,
  type ServerProvider,
} from "@drgloo/contracts";

import type { AutoRouteRequest } from "./AutoRouter.ts";

export const isAutoThread = (thread: Pick<OrchestrationV2AppThread, "modelRouting">) =>
  thread.modelRouting?.mode === "auto";

const ACTIVE_TASK_STATUSES: ReadonlySet<OrchestrationV2Subagent["status"]> = new Set([
  "idle",
  "pending",
  "running",
  "waiting",
]);

/** Delegated tasks that still hold one of the thread's Auto slots. */
export const runningDelegatedTaskCount = (
  subagents: ReadonlyArray<Pick<OrchestrationV2Subagent, "origin" | "status">>,
) =>
  subagents.filter((task) => task.origin === "app_owned" && ACTIVE_TASK_STATUSES.has(task.status))
    .length;

/** The router request for a delegated task of an Auto thread; the thread's own model counts as the parent's. */
export function delegatedRouteRequest(input: {
  readonly thread: Pick<OrchestrationV2AppThread, "projectId" | "modelRouting" | "modelSelection">;
  readonly cwd: string | undefined;
  readonly role: AutoRoutingRole;
  readonly demand: AutoRoutingDemand;
  readonly runtimeMode: RuntimeMode;
  readonly requireRuntimeMode?: boolean | undefined;
  readonly interactionMode: ProviderInteractionMode;
  readonly authorModel?: AutoRouteModelRef | undefined;
  readonly excludeProviderInstanceIds?: ReadonlyArray<ProviderInstanceId> | undefined;
  readonly providers?: ReadonlyArray<ServerProvider> | undefined;
}): AutoRouteRequest {
  const authorModel =
    input.role === "review"
      ? (input.authorModel ?? {
          providerInstanceId: input.thread.modelSelection.instanceId,
          model: input.thread.modelSelection.model,
        })
      : undefined;
  return {
    projectId: input.thread.projectId,
    cwd: input.cwd,
    role: input.role,
    demand: input.demand,
    modelRouting: input.thread.modelRouting,
    runtimeMode: input.runtimeMode,
    requireRuntimeMode: input.requireRuntimeMode,
    interactionMode: input.interactionMode,
    parentProviderInstanceId: input.thread.modelSelection.instanceId,
    providers: input.providers,
    ...(authorModel === undefined && input.excludeProviderInstanceIds === undefined
      ? {}
      : {
          exclude: {
            ...(authorModel === undefined ? {} : { authorModel }),
            ...(input.excludeProviderInstanceIds === undefined
              ? {}
              : { providerInstanceIds: input.excludeProviderInstanceIds }),
          },
        }),
  };
}

const TIER_ORDER: ReadonlyArray<ModelTier> = ["frontier", "standard", "fast"];

/**
 * Tiers with at least one model Auto could pick right now, given a light `general` route over the
 * same providers: light general work has no minimum tier, so only usability filters a model out.
 */
export function availableAutoTiers(
  providers: ReadonlyArray<ServerProvider>,
  route: Pick<AutoRouteResult, "filtered">,
): ReadonlyArray<ModelTier> {
  const tiers = new Set<ModelTier>();
  for (const provider of providers) {
    for (const model of provider.models) {
      if (model.tier === undefined) continue;
      const filtered = route.filtered.some(
        (entry) =>
          entry.providerInstanceId === provider.instanceId &&
          (entry.model === undefined || entry.model === model.slug),
      );
      if (!filtered) tiers.add(model.tier);
    }
  }
  return TIER_ORDER.filter((tier) => tiers.has(tier));
}
