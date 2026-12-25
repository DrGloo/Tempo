import { type ThreadId } from "@drgloo/contracts/baseSchemas";
import {
  type OrchestrationV2DomainEvent,
  type OrchestrationV2Run,
  type OrchestrationV2Subagent,
  type OrchestrationV2ThreadProjection,
} from "@drgloo/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

import { isActiveRun } from "./CommandPolicy.ts";
import type { ProjectionRecordFilter } from "./ProjectionStore.ts";

/**
 * Managed review slots belong to a logical turn: the run that planned them plus the delegated
 * completion runs that resume it. These reads find that run and decide whether the turn is over.
 */
export type AutoReviewTurnRead<E> = (
  threadId: ThreadId,
  fields: ReadonlyArray<"runs" | "messages" | "subagents">,
  filter: ProjectionRecordFilter,
) => Effect.Effect<
  Partial<Pick<OrchestrationV2ThreadProjection, "runs" | "messages" | "subagents">>,
  E
>;

// Each link is a delegation the lead yielded on; a real turn never nests this deep.
const MAX_WAKE_LINKS = 8;

const ACTIVE_RUN_STATUSES = ["preparing", "starting", "running", "waiting"] as const;

/** The run whose open cohort woke `run`, while that cohort still owns the wake's generation. */
const wakeParent = Effect.fnUntraced(function* <E>(
  read: AutoReviewTurnRead<E>,
  run: OrchestrationV2Run,
) {
  const { messages = [] } = yield* read(run.threadId, ["messages"], {
    messageIds: [run.userMessageId],
    messageRoles: ["user"],
  });
  const wake = messages.find((message) => message.id === run.userMessageId)?.delegatedCompletion;
  if (wake === undefined) return undefined;
  const { runs = [] } = yield* read(run.threadId, ["runs"], { runIds: [wake.parentRunId] });
  const parent = runs.find((candidate) => candidate.id === wake.parentRunId);
  const cohort = parent?.delegatedCompletion;
  // Stop or disposal ends the turn; a generation the cohort never issued is not its delivery.
  return cohort?.disposition === "open" && wake.generation < cohort.nextGeneration
    ? parent
    : undefined;
});

/** The run holding the review plan of the logical turn `run` belongs to, if any. */
export const autoReviewPlanOwner = Effect.fnUntraced(function* <E>(
  read: AutoReviewTurnRead<E>,
  run: OrchestrationV2Run,
) {
  let current: OrchestrationV2Run | undefined = run;
  for (let link = 0; current !== undefined && link <= MAX_WAKE_LINKS; link++) {
    if (current.routing?.review !== undefined) return current;
    current = yield* wakeParent(read, current);
  }
  return undefined;
});

const isTerminalTask = (status: OrchestrationV2Subagent["status"]) =>
  status === "completed" ||
  status === "failed" ||
  status === "cancelled" ||
  status === "interrupted";

/** Delegated work whose result will still wake its run. */
const owesWake = (task: OrchestrationV2Subagent) =>
  task.origin === "app_owned" &&
  (!isTerminalTask(task.status) ||
    task.completionDelivery?.state === "pending" ||
    task.completionDelivery?.state === "claimed");

/**
 * Whether the logical turn `owner` planned can still use its slots: a run of it is active, or one
 * yielded with delegated work whose completion will resume it. `updated` is a write not yet
 * applied, which takes precedence over the stored copy of that run.
 */
export const autoReviewTurnLive = Effect.fnUntraced(function* <E>(
  read: AutoReviewTurnRead<E>,
  owner: OrchestrationV2Run,
  updated?: OrchestrationV2Run,
  batch: ReadonlyArray<OrchestrationV2DomainEvent> = [],
) {
  const current = (run: OrchestrationV2Run) => (run.id === updated?.id ? updated : run);
  const root = current(owner);
  if (isActiveRun(root)) return true;
  // Stop, failure or recovery ends the turn; only a completed lead can be waiting on delegation.
  if (
    root.status !== "completed" ||
    (root.delegatedCompletion && root.delegatedCompletion.disposition !== "open")
  )
    return false;
  // A delegation and its caller’s yield may commit together, before either is readable.
  if (
    updated?.status === "completed" &&
    (!updated.delegatedCompletion || updated.delegatedCompletion.disposition === "open") &&
    batch.some(
      (event) =>
        event.type === "subagent.updated" &&
        event.threadId === root.threadId &&
        event.payload.runId === updated.id &&
        owesWake(event.payload),
    )
  )
    return true;
  const { runs: active = [] } = yield* read(root.threadId, ["runs"], {
    runStatuses: [...ACTIVE_RUN_STATUSES],
  });
  const { subagents = [] } = yield* read(root.threadId, ["subagents"], {
    omitSettledSubagents: true,
  });
  const waitingIds = new Set(
    subagents.flatMap((task) => (task.runId !== null && owesWake(task) ? [task.runId] : [])),
  );
  const { runs: waiting = [] } =
    waitingIds.size === 0
      ? { runs: [] }
      : yield* read(root.threadId, ["runs"], { runIds: [...waitingIds] });
  const candidates = new Map<string, OrchestrationV2Run>();
  for (const run of [...active, ...waiting]) candidates.set(run.id, current(run));
  if (updated !== undefined && updated.threadId === root.threadId) {
    candidates.set(updated.id, updated);
  }
  for (const candidate of candidates.values()) {
    const continues =
      isActiveRun(candidate) ||
      (candidate.status === "completed" &&
        candidate.delegatedCompletion?.disposition !== "stopped" &&
        candidate.delegatedCompletion?.disposition !== "disposed" &&
        waitingIds.has(candidate.id));
    if (!continues) continue;
    let run: OrchestrationV2Run | undefined = candidate;
    for (let link = 0; run !== undefined && link <= MAX_WAKE_LINKS; link++) {
      if (run.id === root.id) return true;
      run = yield* wakeParent(read, run);
    }
  }
  return false;
});
