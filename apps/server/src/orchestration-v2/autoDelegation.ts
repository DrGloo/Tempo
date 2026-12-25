import {
  type AutoRouteModelRef,
  type AutoRouteResult,
  type AutoRoutingDemand,
  type AutoRoutingRole,
  type ModelTier,
  type RoutingDecisionRerouteReason,
} from "@drgloo/contracts/autoRouting";
import {
  ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
  type OrchestrationV2AppThread,
  type OrchestrationV2ProviderThread,
  type OrchestrationV2ProviderTurn,
  type OrchestrationV2Run,
  type OrchestrationV2Subagent,
  type OrchestrationV2TurnItem,
} from "@drgloo/contracts/orchestrationV2";
import { type ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type ProviderInteractionMode, type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { type ServerProvider } from "@drgloo/contracts/server";
import { latestRootProviderFailureItem } from "@drgloo/shared/orchestrationV2ThreadError";

import type { AutoRouteRequest } from "./AutoRouter.ts";

export const isAutoThread = (thread: Pick<OrchestrationV2AppThread, "modelRouting">) =>
  thread.modelRouting?.mode === "auto";

/** An Auto thread that leads its own team; a delegated task never does. */
export const leadsAutoTeam = (thread: Pick<OrchestrationV2AppThread, "modelRouting" | "lineage">) =>
  isAutoThread(thread) && thread.lineage.relationshipToParent !== "subagent";

export function autoOwnerEvidence(
  run:
    | Pick<OrchestrationV2Run, "rootNodeId" | "modelSelection" | "providerInstanceId" | "routing">
    | undefined,
  owner:
    | Pick<OrchestrationV2ProviderThread, "id" | "nativeThreadRef" | "providerInstanceId">
    | undefined,
  turn:
    | Pick<
        OrchestrationV2ProviderTurn,
        | "status"
        | "nodeId"
        | "providerThreadId"
        | "nativeThreadRef"
        | "promptDropped"
        | "model"
        | "tokenUsage"
      >
    | undefined,
  compacted = false,
): Pick<AutoRouteRequest, "incumbent" | "usage"> {
  if (
    !run?.routing ||
    !owner?.nativeThreadRef?.nativeId ||
    owner.providerInstanceId !== run.providerInstanceId ||
    turn?.status !== "completed" ||
    turn.promptDropped ||
    turn.nodeId !== run.rootNodeId ||
    turn.providerThreadId !== owner.id ||
    (turn.nativeThreadRef &&
      (turn.nativeThreadRef.nativeId !== owner.nativeThreadRef.nativeId ||
        turn.nativeThreadRef.driver !== owner.nativeThreadRef.driver)) ||
    (turn.model && turn.model !== run.modelSelection.model)
  )
    return {};
  return {
    incumbent: {
      providerInstanceId: run.providerInstanceId,
      model: run.modelSelection.model,
      demand: run.routing.demand,
      policy: run.routing.policy,
    },
    ...(!compacted && turn.model && turn.nativeThreadRef && turn.tokenUsage
      ? { usage: turn.tokenUsage }
      : {}),
  };
}

const ACTIVE_TASK_STATUSES: ReadonlySet<OrchestrationV2Subagent["status"]> = new Set([
  "pending",
  "running",
  "waiting",
]);

/** Delegated tasks, local or remote, that hold one of the thread's Auto slots. */
export const runningDelegatedTaskCount = (
  subagents: ReadonlyArray<Pick<OrchestrationV2Subagent, "origin" | "status">>,
) =>
  subagents.filter((task) => task.origin === "app_owned" && ACTIVE_TASK_STATUSES.has(task.status))
    .length;

export const autoTeamFullMessage = (running: number) =>
  `${running} delegated tasks are already running, the most this Auto thread runs at once. Nothing was started. Continue when a running task's completion wakes this thread, then delegate again.`;

/** The router request for a delegated task of an Auto thread; the thread's own model counts as the parent's. */
export function delegatedRouteRequest(input: {
  readonly thread: Pick<OrchestrationV2AppThread, "projectId" | "modelRouting" | "modelSelection">;
  readonly cwd: string | undefined;
  readonly role: AutoRoutingRole;
  readonly demand: AutoRoutingDemand;
  readonly runtimeMode: RuntimeMode;
  readonly requireRuntimeMode?: boolean | undefined;
  readonly interactionMode: ProviderInteractionMode;
  readonly reviewPeer?: AutoRouteModelRef | undefined;
  readonly previousDimensions?: AutoRouteRequest["previousDimensions"];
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
    reviewPeer: input.reviewPeer,
    previousDimensions: input.previousDimensions,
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

// True for what a run that did no work may hold: the task prompt, its failure and bookkeeping.
// Anything else is work a restart could repeat, so a task that has it never reroutes.
const ITEM_BEFORE_WORK: Record<OrchestrationV2TurnItem["type"], boolean> = {
  user_message: true,
  reasoning: true,
  system_notice: true,
  checkpoint: true,
  handoff: true,
  error: true,
  notification: false,
  assistant_message: false,
  proposed_plan: false,
  todo_list: false,
  user_input_request: false,
  file_change: false,
  command_execution: false,
  file_search: false,
  web_search: false,
  approval_request: false,
  run_interrupt_request: false,
  run_interrupt_result: false,
  compaction: false,
  fork: false,
  thread_created: false,
  subagent: false,
  dynamic_tool: false,
  secret_request: false,
  link_request: false,
  feedback_request: false,
  handoff_request: false,
};

/** The items `autoRerouteReason` reads: every kind of work, and the failure. */
export const AUTO_REROUTE_TURN_ITEM_TYPES = [
  ...Object.entries(ITEM_BEFORE_WORK).flatMap(([type, beforeWork]) =>
    beforeWork ? [] : [type as OrchestrationV2TurnItem["type"]],
  ),
  "error" as const,
];

/**
 * Why a failed task run may start again on another model, or undefined when it may not: the
 * provider could not take it (not the task's own fault, not its workspace), and it did no work.
 */
export function autoRerouteReason(
  run: OrchestrationV2Run,
  turnItems: ReadonlyArray<OrchestrationV2TurnItem>,
): RoutingDecisionRerouteReason | undefined {
  const failureItem = latestRootProviderFailureItem(run, turnItems);
  if (
    failureItem === null ||
    failureItem.failure.code === ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE ||
    turnItems.some(
      (item) =>
        item.runId === run.id &&
        item.id !== failureItem.id &&
        (item.type === "error" || !ITEM_BEFORE_WORK[item.type]),
    )
  )
    return undefined;
  switch (failureItem.failure.class) {
    case "usage_limit":
      return "usage_limit";
    case "provider_error":
    case "transport_error":
      return "provider_unavailable";
    default:
      return undefined;
  }
}
