import { type RoutingDecisionRerouteReason } from "@drgloo/contracts/autoRouting";
import {
  ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
  type OrchestrationV2ProviderTurn,
  type OrchestrationV2Run,
  type OrchestrationV2TurnItem,
} from "@drgloo/contracts/orchestrationV2";
import { latestRootProviderFailureItem } from "@drgloo/shared/orchestrationV2ThreadError";

// Unlike a delegated task, a lead run that reasoned has already been served by the model.
const LEAD_ITEM_BEFORE_WORK: ReadonlySet<OrchestrationV2TurnItem["type"]> = new Set([
  "user_message",
  "system_notice",
  "checkpoint",
  "handoff",
  "error",
]);

/** Every item type `leadRecoveryReason` reads; anything else is work by definition. */
export const LEAD_RECOVERY_TURN_ITEM_TYPES: ReadonlyArray<OrchestrationV2TurnItem["type"]> = [
  "user_message",
  "error",
  "reasoning",
  "notification",
  "assistant_message",
  "proposed_plan",
  "todo_list",
  "user_input_request",
  "file_change",
  "command_execution",
  "file_search",
  "web_search",
  "approval_request",
  "run_interrupt_request",
  "run_interrupt_result",
  "compaction",
  "fork",
  "thread_created",
  "subagent",
  "dynamic_tool",
  "secret_request",
  "link_request",
  "feedback_request",
  "handoff_request",
];

export const leadRecoveryEffectId = (runId: OrchestrationV2Run["id"]) =>
  `effect:auto-lead-recovery:${runId}`;

/** A lead run Auto may still try to recover; persisted state alone decides, so restarts agree. */
export const mayAwaitLeadRecovery = (run: OrchestrationV2Run) =>
  run.status === "failed" &&
  run.routing?.role === "lead" &&
  run.routing.plan?.allowRecovery === true &&
  (run.routing.review?.starts ?? 0) === 0 &&
  run.routing.reroutedFrom === undefined &&
  run.routing.recovery === undefined &&
  run.restartContinuationOfRunId === undefined &&
  run.manualContinuationOfRunId === undefined &&
  run.usageLimitContinuationOfRunId === undefined &&
  run.steerWhenReadyRunId === undefined &&
  run.delegatedCompletion === undefined &&
  run.delegatedTaskId === undefined;

/**
 * The provider turn whose usage decides whether its assistant text was the CLI's own notice of the
 * refusal (Claude records a "<synthetic>" API error reply). Undefined when no reply needs it.
 */
export function leadRecoveryNoticeTurnId(
  run: OrchestrationV2Run,
  turnItems: ReadonlyArray<OrchestrationV2TurnItem>,
): OrchestrationV2ProviderTurn["id"] | undefined {
  if (!mayAwaitLeadRecovery(run)) return undefined;
  if (!turnItems.some((item) => item.runId === run.id && item.type === "assistant_message"))
    return undefined;
  return latestRootProviderFailureItem(run, turnItems)?.providerTurnId ?? undefined;
}

/**
 * Why a failed Auto lead run may start once more on another model, or undefined when it may not.
 * Requires the adapter's attestation that the service refused the turn, and no recorded work,
 * steer or second failure. A reply counts as no work only inside the refused provider turn, and
 * only when that turn recorded zero output tokens. Missing evidence is never read as safe.
 */
export function leadRecoveryReason(
  run: OrchestrationV2Run,
  turnItems: ReadonlyArray<OrchestrationV2TurnItem>,
  refusedTurn?: Pick<OrchestrationV2ProviderTurn, "id" | "turnTokenUsage">,
): RoutingDecisionRerouteReason | undefined {
  if (!mayAwaitLeadRecovery(run)) return undefined;
  const failureItem = latestRootProviderFailureItem(run, turnItems);
  const rejection = failureItem?.failure.rejection;
  const silent =
    failureItem !== null &&
    refusedTurn !== undefined &&
    refusedTurn.id === failureItem.providerTurnId &&
    refusedTurn.turnTokenUsage?.outputTokens === 0 &&
    (refusedTurn.turnTokenUsage.reasoningTokens ?? 0) === 0 &&
    refusedTurn.turnTokenUsage.localCommand !== true;
  if (
    failureItem === null ||
    rejection === undefined ||
    failureItem.failure.code === ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE ||
    turnItems.some(
      (item) =>
        item.runId === run.id &&
        item.id !== failureItem.id &&
        !(
          silent &&
          item.type === "assistant_message" &&
          item.providerTurnId === failureItem.providerTurnId
        ) &&
        (item.type === "error" ||
          !LEAD_ITEM_BEFORE_WORK.has(item.type) ||
          (item.type === "user_message" &&
            (item.inputIntent === "steer" || item.inputIntent === "promoted_queued_to_steer"))),
    )
  )
    return undefined;
  if (rejection === "quota") {
    return failureItem.failure.class === "usage_limit" ? "usage_limit" : undefined;
  }
  return failureItem.failure.class === "provider_error" ? "provider_unavailable" : undefined;
}
