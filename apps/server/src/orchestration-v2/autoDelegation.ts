import {
  type AutoRouteModelRef,
  type AutoRouteResult,
  type AutoRoutingDemand,
  type AutoRoutingRole,
  type ModelTier,
  type OrchestrationV2AppThread,
  type OrchestrationV2Subagent,
  type ProviderInstanceId,
  resolveProjectAutoModePolicy,
  type ServerProvider,
  type ServerSettings,
} from "@drgloo/contracts";
import { routeAuto } from "@drgloo/shared/autoRouting";

type RoutingSettings = Pick<
  ServerSettings,
  "autoMode" | "providerInstances" | "projectSettingsOverrides"
>;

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

const capableDrivers = (
  providers: ReadonlyArray<ServerProvider>,
  orchestrationCapableInstanceIds: ReadonlySet<ProviderInstanceId>,
) =>
  new Set(
    providers
      .filter((provider) => orchestrationCapableInstanceIds.has(provider.instanceId))
      .map((provider) => provider.driver),
  );

/** Routes a delegated task of an Auto thread; the thread's own model counts as the parent's. */
export function routeDelegatedTask(input: {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly settings: RoutingSettings;
  readonly thread: Pick<OrchestrationV2AppThread, "projectId" | "modelRouting" | "modelSelection">;
  readonly role: AutoRoutingRole;
  readonly demand: AutoRoutingDemand;
  readonly now: number;
  readonly orchestrationCapableInstanceIds: ReadonlySet<ProviderInstanceId>;
  readonly authorModel?: AutoRouteModelRef | undefined;
  readonly excludeProviderInstanceIds?: ReadonlyArray<ProviderInstanceId> | undefined;
}): AutoRouteResult {
  const authorModel =
    input.role === "review"
      ? (input.authorModel ?? {
          providerInstanceId: input.thread.modelSelection.instanceId,
          model: input.thread.modelSelection.model,
        })
      : undefined;
  return routeAuto({
    providers: input.providers,
    settings: input.settings,
    projectId: input.thread.projectId,
    now: input.now,
    role: input.role,
    demand: input.demand,
    policy:
      input.thread.modelRouting?.policy ??
      resolveProjectAutoModePolicy(input.settings, input.thread.projectId),
    parentProviderInstanceId: input.thread.modelSelection.instanceId,
    supportedAdapterDrivers: capableDrivers(input.providers, input.orchestrationCapableInstanceIds),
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
  });
}

const TIER_ORDER: ReadonlyArray<ModelTier> = ["frontier", "standard", "fast"];

/** Tiers with at least one model Auto could pick right now. */
export function availableAutoTiers(input: {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly settings: RoutingSettings;
  readonly thread: Pick<OrchestrationV2AppThread, "projectId" | "modelRouting" | "modelSelection">;
  readonly now: number;
  readonly orchestrationCapableInstanceIds: ReadonlySet<ProviderInstanceId>;
}): ReadonlyArray<ModelTier> {
  // Light general work has no minimum tier, so only usability filters a model out.
  const route = routeDelegatedTask({ ...input, role: "general", demand: "light" });
  const tiers = new Set<ModelTier>();
  for (const provider of input.providers) {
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
