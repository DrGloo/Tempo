import {
  ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
  type OrchestrationV2Run,
  type OrchestrationV2TurnItem,
} from "@drgloo/contracts";

import { latestExecutedRun } from "@drgloo/shared/orchestrationV2ThreadError";

import type { ThreadStructureTurnItem } from "./models.ts";

const WORKSPACE_PREPARATION_INPUT = "Preparing workspace";

export function turnItemIsWorkspacePreparation(item: OrchestrationV2TurnItem): boolean {
  return (
    (item.type === "command_execution" && item.input === WORKSPACE_PREPARATION_INPUT) ||
    (item.status === "cancelled" &&
      (item.type === "run_interrupt_request" ||
        item.type === "run_interrupt_result" ||
        (item.type === "error" &&
          item.failure.code === ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE)))
  );
}

/** A reply the provider withdrew after a retry replaced it; it has nothing to show. */
export function turnItemIsWithdrawnReply(item: OrchestrationV2TurnItem): boolean {
  return (
    item.type === "assistant_message" &&
    item.status === "cancelled" &&
    item.text.length === 0 &&
    !item.attachments?.length
  );
}

export function workspacePreparationRetryRunIds(
  runs: ReadonlyArray<
    Pick<
      OrchestrationV2Run,
      "id" | "status" | "workspacePreparation" | "ordinal" | "startedAt" | "completedAt"
    >
  >,
  items: ReadonlyArray<ThreadStructureTurnItem>,
): ReadonlySet<OrchestrationV2Run["id"]> {
  const latestRunId = latestExecutedRun(runs)?.id;
  const stoppedRuns = new Map<OrchestrationV2Run["id"], "failed" | "interrupted">();
  for (const run of runs) {
    if (run.workspacePreparation === undefined) continue;
    if (run.status === "failed") {
      stoppedRuns.set(run.id, "failed");
    } else if (
      run.status === "interrupted" &&
      run.startedAt === null &&
      run.workspacePreparation.type === "worktree" &&
      run.id === latestRunId
    ) {
      stoppedRuns.set(run.id, "interrupted");
    }
  }
  const retryable = new Set<OrchestrationV2Run["id"]>();
  if (stoppedRuns.size === 0) return retryable;
  for (const item of items) {
    if (item.runId === null) continue;
    const runStatus = stoppedRuns.get(item.runId);
    if (runStatus === "failed" && isFailedPreparation(item)) retryable.add(item.runId);
    if (runStatus === "interrupted" && isStoppedPreparation(item)) retryable.add(item.runId);
  }
  return retryable;
}

function isFailedPreparation(item: ThreadStructureTurnItem): boolean {
  return (
    item.type === "error" &&
    item.status === "failed" &&
    item.failure.code === ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE
  );
}

/** A setup the user stopped before it finished. */
function isStoppedPreparation(item: ThreadStructureTurnItem): boolean {
  return (
    item.type === "command_execution" &&
    item.input === WORKSPACE_PREPARATION_INPUT &&
    item.status === "interrupted"
  );
}