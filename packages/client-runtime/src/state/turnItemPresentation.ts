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
    (item.type === "error" &&
      item.status === "cancelled" &&
      item.failure.code === ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE) ||
    // Only a setup retry cancels a Stop; the retried run is no longer interrupted.
    ((item.type === "run_interrupt_request" || item.type === "run_interrupt_result") &&
      item.status === "cancelled")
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
  // A stopped setup is retryable only while it is the latest run that executed, as the server
  // requires: an older one would run out of order.
  const latestRunId = latestExecutedRun(runs)?.id;
  const endedRuns = new Map(
    runs.flatMap((run) =>
      (run.status === "failed" || (run.status === "interrupted" && run.id === latestRunId)) &&
      run.workspacePreparation !== undefined
        ? [[run.id, run.status] as const]
        : [],
    ),
  );
  const retryable = new Set<OrchestrationV2Run["id"]>();
  if (endedRuns.size === 0) return retryable;
  for (const item of items) {
    if (item.runId === null) continue;
    const ending = endedRuns.get(item.runId);
    if (ending === "failed" && isFailedPreparation(item)) retryable.add(item.runId);
    if (ending === "interrupted" && isStoppedPreparation(item)) retryable.add(item.runId);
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
