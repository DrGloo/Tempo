import {
  ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2Run,
  type OrchestrationV2TurnItem,
} from "@drgloo/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  turnItemIsWorkspacePreparation,
  workspacePreparationRetryRunIds,
} from "./turnItemPresentation.ts";

function command(input: string): OrchestrationV2TurnItem {
  const now = DateTime.makeUnsafe("2026-08-03T00:00:00.000Z");
  return {
    id: TurnItemId.make("item-command"),
    threadId: ThreadId.make("thread-1"),
    runId: RunId.make("run-1"),
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 1,
    status: "completed",
    title: "Workspace ready",
    startedAt: now,
    completedAt: now,
    updatedAt: now,
    type: "command_execution",
    input,
    output: "Workspace preparation completed.",
    exitCode: 0,
  };
}

function preparationFailure(
  status: OrchestrationV2TurnItem["status"],
  code: string | null = ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
): OrchestrationV2TurnItem {
  const {
    input: _input,
    output: _output,
    exitCode: _exitCode,
    ...base
  } = command("") as Extract<OrchestrationV2TurnItem, { type: "command_execution" }>;
  return {
    ...base,
    id: TurnItemId.make("item-error"),
    status,
    title: "Workspace preparation failed",
    type: "error",
    failure: { class: "validation_error", message: "fetch failed", code, retryable: false },
  };
}

const worktree = { type: "worktree", baseRef: "main" } as const;
function run(
  status: OrchestrationV2Run["status"],
  workspacePreparation?: typeof worktree,
  ordinal = 1,
): Pick<
  OrchestrationV2Run,
  "id" | "status" | "workspacePreparation" | "ordinal" | "startedAt" | "completedAt"
> {
  const ended = status !== "queued" && status !== "cancelled";
  const preProviderInterrupt =
    status === "interrupted" && workspacePreparation?.type === "worktree";
  return {
    id: RunId.make(`run-${ordinal}`),
    ordinal,
    status,
    startedAt: preProviderInterrupt ? null : ended ? DateTime.makeUnsafe(ordinal * 1000) : null,
    completedAt: ended ? DateTime.makeUnsafe(ordinal * 1000) : null,
    ...(workspacePreparation === undefined ? {} : { workspacePreparation }),
  };
}

describe("turnItemIsWorkspacePreparation", () => {
  it("hides a preparation failure only once a retry cancelled it", () => {
    expect(turnItemIsWorkspacePreparation(preparationFailure("failed"))).toBe(false);
    expect(turnItemIsWorkspacePreparation(preparationFailure("cancelled"))).toBe(true);
    expect(turnItemIsWorkspacePreparation(preparationFailure("cancelled", null))).toBe(false);
    const {
      input: _input,
      output: _output,
      exitCode: _exitCode,
      ...base
    } = command("") as Extract<OrchestrationV2TurnItem, { type: "command_execution" }>;
    const interrupted = (status: OrchestrationV2TurnItem["status"]): OrchestrationV2TurnItem => ({
      ...base,
      status,
      type: "run_interrupt_result",
      message: "Run interrupted before provider start",
    });
    expect(turnItemIsWorkspacePreparation(interrupted("interrupted"))).toBe(false);
    expect(turnItemIsWorkspacePreparation(interrupted("cancelled"))).toBe(true);
  });
});

describe("workspacePreparationRetryRunIds", () => {
  it("offers a retry for an interrupted checkout before the provider starts", () => {
    const stopped = run("interrupted", worktree);
    const interrupted = { ...command("Preparing workspace"), status: "interrupted" as const };
    expect([...workspacePreparationRetryRunIds([stopped], [interrupted])]).toEqual([stopped.id]);
    expect(
      workspacePreparationRetryRunIds(
        [{ ...stopped, startedAt: DateTime.makeUnsafe("2026-08-03T00:00:00.000Z") }],
        [interrupted],
      ).size,
    ).toBe(0);
    expect(workspacePreparationRetryRunIds([stopped], [command("Preparing workspace")]).size).toBe(
      0,
    );
  });

  it("offers a retry while the run still ends in its failed preparation", () => {
    const failure = [preparationFailure("failed")];
    expect([...workspacePreparationRetryRunIds([run("failed", worktree)], failure)]).toEqual([
      RunId.make("run-1"),
    ]);
    expect(workspacePreparationRetryRunIds([run("preparing", worktree)], failure).size).toBe(0);
    expect(workspacePreparationRetryRunIds([run("failed")], failure).size).toBe(0);
    expect(
      workspacePreparationRetryRunIds(
        [run("failed", worktree)],
        [preparationFailure("failed", "provider_crashed")],
      ).size,
    ).toBe(0);
    // regression: upstream #37196
    const stopped = [{ ...command("Preparing workspace"), status: "interrupted" as const }];
    expect([...workspacePreparationRetryRunIds([run("interrupted", worktree)], stopped)]).toEqual([
      RunId.make("run-1"),
    ]);
    expect(
      workspacePreparationRetryRunIds(
        [run("interrupted", worktree)],
        [command("Preparing workspace")],
      ).size,
    ).toBe(0);
    // A held message deleted after the stop leaves a cancelled run that never started.
    expect([
      ...workspacePreparationRetryRunIds(
        [run("interrupted", worktree), run("cancelled", undefined, 2)],
        stopped,
      ),
    ]).toEqual([RunId.make("run-1")]);
    // A later run has started since the stop.
    expect(
      workspacePreparationRetryRunIds(
        [run("interrupted", worktree), run("completed", undefined, 2)],
        stopped,
      ).size,
    ).toBe(0);
  });
});
