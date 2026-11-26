import { assert, describe, it } from "@effect/vitest";
import { RunId, ThreadId, type OrchestrationV2DomainEvent } from "@drgloo/contracts";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as Scheduler from "../scheduling/Scheduler.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as Orchestrator from "./Orchestrator.ts";
import { USAGE_LIMIT_RETRY_DELAYS_MS } from "@drgloo/shared/usageLimits";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";
import * as UsageLimitRecoveryWorker from "./UsageLimitRecoveryWorker.ts";
import { limitRecoveryCommand } from "./UsageLimitRecoveryWorker.ts";

it.effect("idle sweeps skip SQL until the next wake time or a relevant event", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-07-01T09:00:00.000Z"));
    const startMs = Date.parse("2026-07-01T09:00:00.000Z");
    const queries = yield* Queue.unbounded<number>();
    const events = yield* Queue.unbounded<OrchestrationV2DomainEvent>();
    const layer = UsageLimitRecoveryWorker.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          Scheduler.layer,
          Layer.mock(ProjectionStore.ProjectionStoreV2)({
            getLimitRecoveryCandidates: () =>
              Clock.currentTimeMillis.pipe(
                Effect.flatMap((nowMs) => Queue.offer(queries, nowMs - startMs)),
                Effect.as([]),
              ),
            // One armed thread resets at 60s.
            getLimitRecoveryWakeAt: (now) =>
              Effect.succeed(
                DateTime.toEpochMillis(now) < startMs + 60_000 ? startMs + 60_000 : null,
              ),
          }),
          Layer.mock(ThreadManagement.ThreadManagementService)({}),
          Layer.mock(Orchestrator.OrchestratorV2)({
            streamDomainEvents: Stream.fromQueue(events),
          }),
          Layer.mock(ServerSettings.ServerSettingsService)({
            getSettings: Effect.succeed({
              autoResumeLimitedThreads: true,
              snoozeLimitedThreads: false,
            } as never),
            streamChanges: Stream.never,
          }),
        ),
      ),
    );
    yield* Effect.gen(function* () {
      assert.equal(yield* Queue.take(queries), 0);
      // Eleven idle ticks before the recorded wake time, then the wake tick itself.
      yield* TestClock.adjust("60 seconds");
      assert.equal(yield* Queue.take(queries), 60_000);
      yield* Queue.offer(events, {
        type: "turn-item.updated",
        payload: { type: "assistant_message" },
      } as never);
      yield* TestClock.adjust("30 seconds");
      yield* Queue.offer(events, { type: "run.updated", payload: { status: "failed" } } as never);
      yield* TestClock.adjust("5 seconds");
      // A streaming item at 90s does not wake it; the failed run does on the 95s tick.
      assert.equal(yield* Queue.take(queries), 95_000);
    }).pipe(Effect.provide(layer));
  }),
);

const HOUR_MS = 60 * 60 * 1000;
const nowMs = Date.parse("2026-10-19T12:00:00.000Z");

const failedThread = (failedAgoMs: number, resetAgoMs: number) => {
  const failedAt = DateTime.makeUnsafe(nowMs - failedAgoMs);
  const candidate: ProjectionStore.ProjectionLimitRecoveryCandidate = {
    id: ThreadId.make("thread:limited"),
    status: "failed",
    lastErrorClass: "usage_limit",
    usageLimitResetAt: DateTime.formatIso(DateTime.makeUnsafe(nowMs - resetAgoMs)),
    latestRunId: RunId.make("run:limited"),
    latestRunCompletedAt: failedAt,
    updatedAt: failedAt,
    archivedAt: null,
    settledOverride: null,
    pendingRuntimeRequest: null,
    limitRecovery: null,
    snoozedUntil: null,
  };
  return candidate;
};

describe("limitRecoveryCommand arming", () => {
  it("does not freshly arm a failure whose reset passed days ago", () => {
    const thread = failedThread(5 * 24 * HOUR_MS, 4 * 24 * HOUR_MS);
    assert.isNull(limitRecoveryCommand(thread, true, nowMs));
    assert.isNull(limitRecoveryCommand(thread, true, nowMs, true));
  });

  it("still arms a failure whose reset only just passed", () => {
    const thread = failedThread(6 * HOUR_MS, HOUR_MS);
    const arm = limitRecoveryCommand(thread, true, nowMs);
    assert.equal(arm?.type, "thread.metadata.update");
  });

  it("arms a reset that is exactly 24 hours overdue", () => {
    const thread = failedThread(30 * HOUR_MS, 24 * HOUR_MS);
    const arm = limitRecoveryCommand(thread, true, nowMs);
    assert.equal(arm?.type, "thread.metadata.update");
  });

  it("does not arm a reset that is 24 hours and 1ms overdue", () => {
    const thread = failedThread(30 * HOUR_MS, 24 * HOUR_MS + 1);
    assert.isNull(limitRecoveryCommand(thread, true, nowMs));
  });
});

describe("limitRecoveryCommand resume", () => {
  it("waits a margin past the reported reset before resuming", () => {
    const failed = failedThread(HOUR_MS, 0);
    const thread: ProjectionStore.ProjectionLimitRecoveryCandidate = {
      ...failed,
      limitRecovery: {
        runId: failed.latestRunId!,
        resetAt: failed.usageLimitResetAt!,
        autoResume: true,
      },
    };
    const resetMs = Date.parse(failed.usageLimitResetAt!);
    const marginMs = ProjectionStore.USAGE_LIMIT_RESUME_MARGIN_MS;
    // A provider can still refuse a resume sent the second its reported reset passes.
    assert.isNull(limitRecoveryCommand(thread, true, resetMs + 1_000));
    assert.isNull(limitRecoveryCommand(thread, true, resetMs + marginMs - 1));
    assert.equal(limitRecoveryCommand(thread, true, resetMs + marginMs)?.type, "message.dispatch");
  });
});

describe("limitRecoveryCommand after a refused resume", () => {
  const previousRunId = RunId.make("run:previous");
  // The resumed run failed an hour ago, reporting the reset the resume was sent after.
  const refused = (
    recovery: Partial<
      NonNullable<ProjectionStore.ProjectionLimitRecoveryCandidate["limitRecovery"]>
    >,
    continuation: RunId | null = previousRunId,
  ): ProjectionStore.ProjectionLimitRecoveryCandidate => {
    const failed = failedThread(HOUR_MS, 2 * HOUR_MS);
    return {
      ...failed,
      latestRunUsageLimitContinuationOfRunId: continuation ?? undefined,
      limitRecovery: {
        runId: previousRunId,
        resetAt: failed.usageLimitResetAt!,
        autoResume: true,
        ...recovery,
      },
    };
  };

  const armedRecovery = (command: ReturnType<typeof limitRecoveryCommand>) =>
    command?.type === "thread.metadata.update" ? command.limitRecovery : undefined;

  // A thread armed by hand follows its own choice even with the global setting off.
  it.each([true, false])("arms a retry of an auto-resume continuation (setting %s)", (setting) => {
    assert.equal(
      armedRecovery(limitRecoveryCommand(refused({}), setting, nowMs))?.autoResume,
      true,
    );
  });

  it("does not retry a run the user started or a cancelled resume", () => {
    assert.isNull(limitRecoveryCommand(refused({}, null), true, nowMs));
    assert.isNull(limitRecoveryCommand(refused({ autoResume: false }), true, nowMs));
  });

  it("records that auto-resume stopped after the last attempt", () => {
    const attempts = USAGE_LIMIT_RETRY_DELAYS_MS.length;
    const last = { attempt: attempts, at: DateTime.formatIso(DateTime.makeUnsafe(nowMs)) };
    const stopped = armedRecovery(limitRecoveryCommand(refused({ retry: last }), true, nowMs));
    assert.equal(stopped?.autoResume, false);
  });

  it("resumes an armed retry at its retry time", () => {
    const failed = failedThread(HOUR_MS, 2 * HOUR_MS);
    const at = nowMs + 60_000;
    const thread: ProjectionStore.ProjectionLimitRecoveryCandidate = {
      ...failed,
      limitRecovery: {
        runId: failed.latestRunId!,
        resetAt: failed.usageLimitResetAt!,
        autoResume: true,
        retry: { attempt: 1, at: DateTime.formatIso(DateTime.makeUnsafe(at)) },
      },
    };
    assert.isNull(limitRecoveryCommand(thread, true, at - 1));
    assert.equal(limitRecoveryCommand(thread, true, at)?.type, "message.dispatch");
  });
});
