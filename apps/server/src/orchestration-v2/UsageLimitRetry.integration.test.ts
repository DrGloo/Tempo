import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  CommandId,
  MessageId,
  ProjectId,
  ProviderThreadId,
  ProviderTurnId,
  ThreadId,
} from "@drgloo/contracts/baseSchemas";
import { type OrchestrationV2DomainEvent } from "@drgloo/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as ProviderAdapter from "@drgloo/provider-core/server/ProviderAdapter";
import { checkpointWorkspace } from "@drgloo/provider-testing/replayWorkspace";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import * as ServerSettings from "../serverSettings.ts";
import { ClaudeProviderCapabilities } from "./Adapters/ClaudeAdapter.ts";
import * as CommandReceiptStore from "./CommandReceiptStore.ts";
import * as EffectWorker from "./EffectWorker.ts";
import * as Orchestrator from "./Orchestrator.ts";
import { USAGE_LIMIT_RETRY_DELAYS_MS } from "@drgloo/shared/usageLimits";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";
import * as UsageLimitRecoveryWorker from "./UsageLimitRecoveryWorker.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";

const driver = ProviderDriverKind.make("claudeAgent");
const instanceId = ProviderInstanceId.make("claudeAgent");
const modelSelection = { instanceId, model: "claude-test" };

// Claude can refuse an auto-resume while still reporting the reset that has just passed.
it.effect.each([
  { armed: "by the global setting", setting: true },
  { armed: "by hand", setting: false },
] as const)(
  "an auto-resume armed $armed and refused with a passed reset retries on a bounded backoff",
  ({ setting }) =>
    Effect.gen(function* () {
      const cwd = yield* checkpointWorkspace("usage-limit-retry");
      const turns: Array<{
        readonly turn: ProviderAdapter.ProviderAdapterTurnInput;
        readonly events: Queue.Queue<ProviderAdapter.ProviderAdapterEvent>;
      }> = [];
      const adapter: ProviderAdapter.ProviderAdapter["Service"] = {
        instanceId,
        driver,
        getCapabilities: () => Effect.succeed(ClaudeProviderCapabilities),
        planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
        openSession: (input) =>
          Effect.gen(function* () {
            const now = yield* DateTime.now;
            const events = yield* Queue.unbounded<ProviderAdapter.ProviderAdapterEvent>();
            return {
              instanceId,
              driver,
              providerSessionId: input.providerSessionId,
              providerSession: {
                id: input.providerSessionId,
                driver,
                providerInstanceId: instanceId,
                status: "ready",
                cwd,
                model: modelSelection.model,
                capabilities: ClaudeProviderCapabilities,
                createdAt: now,
                updatedAt: now,
                lastError: null,
              },
              events: Stream.fromQueue(events),
              ensureThread: ({ threadId }) =>
                Effect.succeed({
                  id: ProviderThreadId.make(`provider-thread:${threadId}`),
                  driver,
                  providerInstanceId: instanceId,
                  providerSessionId: input.providerSessionId,
                  appThreadId: threadId,
                  ownerNodeId: null,
                  nativeThreadRef: { driver, nativeId: `native:${threadId}`, strength: "strong" },
                  nativeConversationHeadRef: null,
                  status: "idle",
                  firstRunOrdinal: null,
                  lastRunOrdinal: null,
                  handoffIds: [],
                  forkedFrom: null,
                  createdAt: now,
                  updatedAt: now,
                }),
              resumeThread: ({ providerThread }) => Effect.succeed(providerThread),
              startTurn: (turn) =>
                Effect.gen(function* () {
                  turns.push({ turn, events });
                  yield* Queue.offer(events, {
                    type: "provider_turn.updated",
                    driver,
                    providerTurn: {
                      id: ProviderTurnId.make(`provider-turn:${turn.attemptId}`),
                      providerThreadId: turn.providerThread.id,
                      nodeId: turn.rootNodeId,
                      runAttemptId: turn.attemptId,
                      nativeTurnRef: null,
                      ordinal: turn.providerTurnOrdinal,
                      status: "running",
                      startedAt: now,
                      completedAt: null,
                    },
                  });
                }),
              steerTurn: () => Effect.die("unused"),
              interruptTurn: () => Effect.void,
              respondToRuntimeRequest: () => Effect.die("unused"),
              readThreadSnapshot: () => Effect.die("unused"),
              rollbackThread: () => Effect.die("unused"),
              forkThread: () => Effect.die("unused"),
            };
          }),
      };
      const layerAdapters = ProviderAdapterRegistry.layerSingle(adapter);
      const layerOrchestrator = ProviderReplayHarness.layerWithRegistry(
        { name: "usage-limit-retry" },
        layerAdapters,
        { runEffectWorker: false },
      );
      const layerOrchestration = Layer.merge(
        layerOrchestrator,
        ThreadManagementService.layer.pipe(
          Layer.provide(layerOrchestrator),
          Layer.provide(ServerSettings.layerTest()),
          Layer.provide(
            CommandReceiptStore.layer.pipe(Layer.provide(SqlitePersistence.layerMemory)),
          ),
        ),
      );
      const sweeps = new Map<string, Effect.Effect<void>>();
      const layerStore = ProjectionStore.layer.pipe(
        Layer.provide(SqlitePersistence.layerMemory),
        Layer.provide(NodeCrypto.layerDigest),
      );
      const layerRecovery = UsageLimitRecoveryWorker.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(Scheduler.Scheduler, {
              register: <E, R>(name: string, work: Effect.Effect<void, E, R>) =>
                Effect.gen(function* () {
                  const context = yield* Effect.context<R>();
                  sweeps.set(name, work.pipe(Effect.provideContext(context), Effect.orDie));
                }),
            }),
            layerStore,
            ServerSettings.layerTest({ autoResumeLimitedThreads: setting }),
          ),
        ),
      );
      const layerTest = Layer.merge(layerRecovery, layerStore).pipe(
        Layer.provideMerge(layerOrchestration),
        Layer.provide(Layer.mergeAll(layerAdapters, NodeServices.layer)),
      );

      yield* Effect.gen(function* () {
        const orchestrator = yield* Orchestrator.OrchestratorV2;
        const projections = yield* ProjectionStore.ProjectionStoreV2;
        const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
        const sweep = Effect.andThen(
          Effect.suspend(() => sweeps.get("usage-limit-recovery")!),
          worker.drain(),
        );
        const threadId = ThreadId.make("thread:usage-limit-retry");
        const watch = (predicate: (event: OrchestrationV2DomainEvent) => boolean) =>
          orchestrator.streamDomainEvents.pipe(
            Stream.filter(predicate),
            Stream.take(1),
            Stream.runDrain,
            Effect.forkScoped,
          );
        const resumes = Effect.map(
          orchestrator.getThreadProjection(threadId),
          (projection) =>
            projection.messages.filter((message) => message.text === "Continue where you left off.")
              .length,
        );
        const recovery = Effect.map(
          orchestrator.getThreadProjection(threadId),
          (projection) => projection.thread.limitRecovery,
        );

        yield* orchestrator.dispatch({
          type: "thread.create",
          commandId: CommandId.make("create"),
          threadId,
          projectId: ProjectId.make("project:usage-limit-retry"),
          title: "Limited",
          modelSelection,
          runtimeMode: "full-access",
          interactionMode: "default",
          branch: null,
          worktreePath: cwd,
          createdBy: "user",
          creationSource: "web",
        });
        const firstRunning = yield* watch(
          (event) => event.type === "provider-turn.updated" && event.payload.status === "running",
        );
        yield* orchestrator.dispatch({
          type: "message.dispatch",
          commandId: CommandId.make("start"),
          threadId,
          messageId: MessageId.make("message:start"),
          text: "Do the work",
          attachments: [],
          dispatchMode: { type: "start_immediately" },
          createdBy: "user",
          creationSource: "web",
        });
        yield* worker.drain();
        yield* Fiber.join(firstRunning);

        const resetAt = DateTime.formatIso(DateTime.add(yield* DateTime.now, { minutes: 1 }));
        const refuseLatestTurn = Effect.gen(function* () {
          const entry = turns.at(-1)!;
          const providerTurn = (yield* orchestrator.getThreadProjection(
            threadId,
          )).providerTurns.find((turn) => turn.runAttemptId === entry.turn.attemptId)!;
          const failed = yield* watch(
            (event) =>
              event.type === "run.updated" &&
              event.payload.id === entry.turn.runId &&
              event.payload.status === "failed",
          );
          const now = yield* DateTime.now;
          yield* Queue.offerAll(entry.events, [
            {
              type: "provider_turn.updated",
              driver,
              providerTurn: { ...providerTurn, status: "failed", completedAt: now },
            },
            {
              type: "turn.terminal",
              driver,
              providerThreadId: providerTurn.providerThreadId,
              providerTurnId: providerTurn.id,
              runOrdinal: entry.turn.runOrdinal,
              failureItemOrdinal: 1,
              status: "failed",
              failure: {
                class: "usage_limit",
                message: "Claude usage limit reached.",
                code: null,
                retryable: null,
                resetAt,
              },
              threadDisposition: "reusable",
            },
          ]);
          yield* Fiber.join(failed);
          yield* worker.drain();
        });
        const resumeAfter = Effect.fn(function* (
          delay: Duration.Duration,
          expectedResumes: number,
        ) {
          const running = yield* watch(
            (event) => event.type === "provider-turn.updated" && event.payload.status === "running",
          );
          yield* TestClock.adjust(Duration.subtract(delay, Duration.millis(1)));
          yield* sweep;
          assert.equal(yield* resumes, expectedResumes - 1);
          yield* TestClock.adjust(Duration.millis(1));
          yield* sweep;
          assert.equal(yield* resumes, expectedResumes);
          yield* Fiber.join(running);
        });

        const setAutoResume = (autoResume: boolean) =>
          Effect.andThen(
            orchestrator.dispatch({
              type: "thread.metadata.update",
              commandId: CommandId.make(`set-auto-resume:${turns.length}:${autoResume}`),
              threadId,
              limitRecovery: { runId: turns.at(-1)!.turn.runId, resetAt, autoResume },
            }),
            worker.drain(),
          );
        const resumeNow = Effect.fn(function* (expectedResumes: number) {
          const running = yield* watch(
            (event) => event.type === "provider-turn.updated" && event.payload.status === "running",
          );
          yield* setAutoResume(true);
          yield* sweep;
          assert.equal(yield* resumes, expectedResumes);
          yield* Fiber.join(running);
        });

        yield* refuseLatestTurn;
        if (setting) yield* sweep;
        else yield* setAutoResume(true);
        yield* resumeAfter(
          Duration.millis(60_000 + ProjectionStore.USAGE_LIMIT_RESUME_MARGIN_MS),
          1,
        );

        for (const [index, delayMs] of USAGE_LIMIT_RETRY_DELAYS_MS.entries()) {
          yield* refuseLatestTurn;
          yield* sweep;
          const wakeAt = yield* projections.getLimitRecoveryWakeAt(yield* DateTime.now);
          const retry = (yield* recovery)?.retry;
          if (index === 0) {
            // Cancel, then Resume now: it resumes at once instead of at the retry time.
            yield* setAutoResume(false);
            yield* resumeNow(index + 2);
            assert.equal((yield* recovery)?.retry?.attempt, 1);
          } else {
            yield* resumeAfter(Duration.millis(delayMs), index + 2);
          }
          // The attempt lives in the projection, so a server restart keeps counting from it.
          assert.equal(retry?.attempt, index + 1);
          assert.equal(wakeAt, Date.parse(retry!.at));
        }

        const attempts = USAGE_LIMIT_RETRY_DELAYS_MS.length;
        yield* refuseLatestTurn;
        yield* sweep;
        yield* TestClock.adjust("2 days");
        yield* sweep;
        assert.equal(yield* resumes, attempts + 1);
        const shell = (yield* orchestrator.getShellSnapshot()).threads.find(
          (thread) => thread.id === threadId,
        )!;
        assert.equal(shell.status, "failed");
        assert.equal(shell.lastErrorClass, "usage_limit");
        // Clients read this as "auto-resume stopped" and offer Resume now.
        assert.equal(shell.limitRecovery?.runId, turns.at(-1)!.turn.runId);
        assert.isFalse(shell.limitRecovery?.autoResume);
        assert.equal(shell.limitRecovery?.retry?.attempt, attempts + 1);
        assert.isNull(yield* projections.getLimitRecoveryWakeAt(yield* DateTime.now));

        // Resume now after auto-resume stopped tries once more, then stops again.
        yield* resumeNow(attempts + 2);
        yield* refuseLatestTurn;
        yield* sweep;
        yield* TestClock.adjust("2 days");
        yield* sweep;
        assert.equal(yield* resumes, attempts + 2);
        assert.isFalse((yield* recovery)?.autoResume);
      }).pipe(Effect.provide(layerTest));
    }),
);
