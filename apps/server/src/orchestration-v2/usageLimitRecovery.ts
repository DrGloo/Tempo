import { CommandId, MessageId } from "@drgloo/contracts/baseSchemas";
import type { OrchestrationV2Command } from "@drgloo/contracts/orchestrationV2";
import { usageLimitRetryExhausted } from "@drgloo/shared/usageLimits";
import * as DateTime from "effect/DateTime";
import * as ProjectionStore from "./ProjectionStore.ts";

export const MAX_OVERDUE_ARM_MS = 24 * 60 * 60 * 1000;

export function limitRecoveryCommand(
  thread: ProjectionStore.ProjectionLimitRecoveryCandidate,
  autoResume: boolean,
  nowMs: number,
  snooze = false,
): OrchestrationV2Command | null {
  if (
    thread.status !== "failed" ||
    thread.lastErrorClass !== "usage_limit" ||
    !thread.latestRunId ||
    !thread.usageLimitResetAt ||
    thread.archivedAt !== null ||
    thread.settledOverride === "settled" ||
    thread.pendingRuntimeRequest !== null
  )
    return null;
  const resetMs = Date.parse(thread.usageLimitResetAt);
  if (!Number.isFinite(resetMs)) return null;
  // An already-expired window reported with a fresh failure retries only on a bounded backoff.
  const endedMs = DateTime.toEpochMillis(
    thread.latestRunCompletedAt ?? thread.latestRunRequestedAt ?? thread.updatedAt,
  );
  const retry =
    resetMs <= endedMs
      ? ProjectionStore.usageLimitRetry(
          thread.limitRecovery,
          {
            id: thread.latestRunId,
            usageLimitContinuationOfRunId: thread.latestRunUsageLimitContinuationOfRunId,
            completedAt: thread.latestRunCompletedAt ?? null,
          },
          thread.usageLimitResetAt,
        )
      : undefined;
  if (retry === null) return null;
  const identity = `${thread.id}:${thread.latestRunId}:${resetMs}`;
  const recovery = thread.limitRecovery;
  if (recovery?.runId !== thread.latestRunId || recovery.resetAt !== thread.usageLimitResetAt) {
    // The refused resume ran on this thread's own choice, so the global setting does not gate it.
    if (retry !== undefined) {
      if (nowMs - Date.parse(retry.at) > MAX_OVERDUE_ARM_MS) return null;
      return {
        type: "thread.metadata.update",
        commandId: CommandId.make(`limit-arm:${identity}`),
        threadId: thread.id,
        limitRecovery: {
          runId: thread.latestRunId,
          resetAt: thread.usageLimitResetAt,
          autoResume: !usageLimitRetryExhausted(retry),
          snooze: false,
        },
      };
    }
    if (nowMs - resetMs > MAX_OVERDUE_ARM_MS) return null;
    // A per-thread resume of the run a refused continuation retries still applies.
    const resumes =
      autoResume ||
      (recovery?.autoResume === true && recovery.runId === thread.refusedContinuationOfRunId);
    if (!resumes && (!snooze || resetMs <= nowMs)) return null;
    return {
      type: "thread.metadata.update",
      commandId: CommandId.make(`limit-arm:${identity}`),
      threadId: thread.id,
      limitRecovery: {
        runId: thread.latestRunId,
        resetAt: thread.usageLimitResetAt,
        autoResume: resumes,
        snooze: snooze && resetMs > nowMs,
      },
    };
  }
  if (
    !recovery.autoResume ||
    (recovery.retry !== undefined
      ? Date.parse(recovery.retry.at)
      : thread.refusedContinuationOfRunId !== undefined
        ? resetMs
        : resetMs + ProjectionStore.USAGE_LIMIT_RESUME_MARGIN_MS) > nowMs ||
    (thread.snoozedUntil != null && DateTime.toEpochMillis(thread.snoozedUntil) > nowMs)
  )
    return null;
  const deliveryIdentity = `${identity}:${recovery.requestId ?? "legacy"}`;
  return {
    type: "message.dispatch",
    commandId: CommandId.make(`limit-resume:${deliveryIdentity}`),
    messageId: MessageId.make(`limit-resume:${deliveryIdentity}`),
    threadId: thread.id,
    usageLimitContinuationOfRunId: thread.latestRunId,
    ...(recovery.requestId === undefined
      ? {}
      : { usageLimitRecoveryRequestId: recovery.requestId }),
    text: "Continue where you left off.",
    attachments: [],
    dispatchMode: { type: "start_immediately" },
    createdBy: "agent",
    creationSource: "server",
  };
}
