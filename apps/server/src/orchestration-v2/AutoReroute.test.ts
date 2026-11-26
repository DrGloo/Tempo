import { assert, it } from "@effect/vitest";
import {
  CommandId,
  MessageId,
  type ModelTier,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderThreadId,
  ProviderTurnId,
  type RoutingDecision,
  type ServerProvider,
  ThreadId,
  TurnItemId,
} from "@drgloo/contracts";
import * as IdAllocator from "@drgloo/provider-core/server/IdAllocator";
import * as ProviderAdapter from "@drgloo/provider-core/server/ProviderAdapter";
import { checkpointWorkspace } from "@drgloo/provider-testing/replayWorkspace";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { ClaudeProviderCapabilitiesV2 } from "./Adapters/ClaudeAdapterV2.ts";
import * as EffectOutbox from "./EffectOutbox.ts";
import * as EffectWorker from "./EffectWorker.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ProviderReplayHarness from "./testkit/ProviderReplayHarness.ts";

const claude = ProviderInstanceId.make("claudeAgent");
const codex = ProviderInstanceId.make("codex");
const parentSelection = { instanceId: claude, model: "claude-frontier" };
const firstSelection = { instanceId: claude, model: "claude-standard" };

/** How a delegated child's turn goes on one provider. */
type ChildTurn = "fail-start" | "usage-limit" | "work-then-usage-limit" | "complete" | "hang";

type Turn = {
  readonly turn: ProviderAdapter.ProviderAdapterV2TurnInput;
  readonly events: Queue.Queue<ProviderAdapter.ProviderAdapterV2Event>;
  readonly instanceId: ProviderInstanceId;
};

const provider = (
  instanceId: ProviderInstanceId,
  models: ReadonlyArray<{ readonly slug: string; readonly tier: ModelTier }>,
): ServerProvider => ({
  instanceId,
  driver: ProviderDriverKind.make(instanceId),
  enabled: true,
  installed: true,
  version: "test",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-11-25T00:00:00.000Z",
  models: models.map((model) => ({
    slug: model.slug,
    name: model.slug,
    isCustom: false,
    capabilities: null,
    tier: model.tier,
  })),
  slashCommands: [],
  skills: [],
});

const claudeProvider = provider(claude, [
  { slug: "claude-frontier", tier: "frontier" },
  { slug: "claude-standard", tier: "standard" },
]);
const codexProvider = provider(codex, [{ slug: "gpt-standard", tier: "standard" }]);

const routing: RoutingDecision = {
  policy: "balanced",
  role: "implementation",
  demand: "standard",
  reasons: ["tier_match"],
  consideredCount: 2,
  filteredCount: 0,
};

const makeAdapter = (input: {
  readonly instanceId: ProviderInstanceId;
  readonly cwd: string;
  readonly child: ChildTurn;
  readonly turns: Array<Turn>;
}): ProviderAdapter.ProviderAdapterV2["Service"] => {
  const { instanceId } = input;
  const driver = ProviderDriverKind.make(instanceId);
  const providerTurn = (turn: Turn["turn"], status: "running" | "completed" | "failed") =>
    Effect.map(DateTime.now, (now) => ({
      type: "provider_turn.updated" as const,
      driver,
      providerTurn: {
        id: ProviderTurnId.make(`provider-turn:${turn.attemptId}`),
        providerThreadId: turn.providerThread.id,
        nodeId: turn.rootNodeId,
        runAttemptId: turn.attemptId,
        nativeTurnRef: null,
        ordinal: turn.providerTurnOrdinal,
        status,
        startedAt: now,
        completedAt: status === "running" ? null : now,
      },
    }));
  const usageLimit = (entry: Turn) =>
    Effect.gen(function* () {
      yield* Queue.offer(entry.events, yield* providerTurn(entry.turn, "failed"));
      yield* Queue.offer(entry.events, {
        type: "turn.terminal",
        driver,
        providerThreadId: entry.turn.providerThread.id,
        providerTurnId: ProviderTurnId.make(`provider-turn:${entry.turn.attemptId}`),
        runOrdinal: entry.turn.runOrdinal,
        failureItemOrdinal: 2,
        status: "failed",
        failure: {
          class: "usage_limit",
          message: "Plan limit reached.",
          code: null,
          retryable: null,
        },
        threadDisposition: "reusable",
      });
    });
  const finish = (entry: Turn, status: "completed" | "interrupted") =>
    Effect.gen(function* () {
      yield* Queue.offer(
        entry.events,
        yield* providerTurn(entry.turn, status === "completed" ? "completed" : "failed"),
      );
      yield* Queue.offer(entry.events, {
        type: "turn.terminal",
        driver,
        providerThreadId: entry.turn.providerThread.id,
        providerTurnId: ProviderTurnId.make(`provider-turn:${entry.turn.attemptId}`),
        runOrdinal: entry.turn.runOrdinal,
        status,
        failure: null,
        threadDisposition: "reusable",
      });
    });
  return {
    instanceId,
    driver,
    getCapabilities: () => Effect.succeed(ClaudeProviderCapabilitiesV2),
    planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
    openSession: (session) =>
      Effect.gen(function* () {
        const now = yield* DateTime.now;
        const events = yield* Queue.unbounded<ProviderAdapter.ProviderAdapterV2Event>();
        return {
          instanceId,
          driver,
          providerSessionId: session.providerSessionId,
          providerSession: {
            id: session.providerSessionId,
            driver,
            providerInstanceId: instanceId,
            status: "ready",
            cwd: input.cwd,
            model: "test",
            capabilities: ClaudeProviderCapabilitiesV2,
            createdAt: now,
            updatedAt: now,
            lastError: null,
          },
          events: Stream.fromQueue(events),
          ensureThread: ({ threadId }) =>
            input.child === "fail-start" && IdAllocator.isDelegatedTaskThread(threadId)
              ? Effect.fail(
                  new ProviderAdapter.ProviderAdapterEnsureThreadError({
                    driver,
                    threadId,
                    cause: new Error("Provider is unavailable"),
                  }),
                )
              : Effect.succeed({
                  id: ProviderThreadId.make(`provider-thread:${instanceId}:${threadId}`),
                  driver,
                  providerInstanceId: instanceId,
                  providerSessionId: session.providerSessionId,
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
              const entry = { turn, events, instanceId };
              input.turns.push(entry);
              yield* Queue.offer(events, yield* providerTurn(turn, "running"));
              if (!IdAllocator.isDelegatedTaskThread(turn.threadId)) return;
              if (input.child === "work-then-usage-limit") {
                const at = yield* DateTime.now;
                yield* Queue.offer(events, {
                  type: "turn_item.updated",
                  driver,
                  turnItem: {
                    id: TurnItemId.make(`item:reasoning:${turn.attemptId}`),
                    threadId: turn.threadId,
                    runId: turn.runId,
                    nodeId: turn.rootNodeId,
                    providerThreadId: turn.providerThread.id,
                    providerTurnId: ProviderTurnId.make(`provider-turn:${turn.attemptId}`),
                    nativeItemRef: null,
                    parentItemId: null,
                    ordinal: 1,
                    status: "completed",
                    title: null,
                    startedAt: at,
                    completedAt: at,
                    updatedAt: at,
                    type: "reasoning",
                    text: "Reading the code",
                    streaming: false,
                  },
                });
              }
              if (input.child === "usage-limit" || input.child === "work-then-usage-limit") {
                yield* usageLimit(entry);
              }
              if (input.child === "complete") yield* finish(entry, "completed");
            }),
          steerTurn: () => Effect.die("unused"),
          // A provider can report its rate limit while Tempo is stopping the turn.
          interruptTurn: ({ providerTurnId }) =>
            Effect.gen(function* () {
              const entry = input.turns.find(
                (candidate) =>
                  candidate.instanceId === instanceId &&
                  ProviderTurnId.make(`provider-turn:${candidate.turn.attemptId}`) ===
                    providerTurnId,
              );
              if (entry === undefined) return;
              if (IdAllocator.isDelegatedTaskThread(entry.turn.threadId)) {
                yield* usageLimit(entry);
              } else {
                yield* finish(entry, "interrupted");
              }
            }),
          respondToRuntimeRequest: () => Effect.die("unused"),
          readThreadSnapshot: () => Effect.die("unused"),
          rollbackThread: () => Effect.die("unused"),
          forkThread: () => Effect.die("unused"),
        };
      }),
  };
};

const runAutoTask = (input: {
  readonly name: string;
  readonly claudeChild: ChildTurn;
  readonly codexChild: ChildTurn;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly routing?: RoutingDecision | undefined;
  readonly stop?: "lead" | "agent";
}) =>
  Effect.gen(function* () {
    const cwd = yield* checkpointWorkspace(input.name);
    const turns: Array<Turn> = [];
    const layerDatabase = SqlitePersistence.layerMemory;
    const layerTest = ProviderReplayHarness.layerWithRegistry(
      { name: input.name },
      ProviderAdapterRegistry.layerFromAdapters([
        makeAdapter({ instanceId: claude, cwd, child: input.claudeChild, turns }),
        makeAdapter({ instanceId: codex, cwd, child: input.codexChild, turns }),
      ]),
      { databaseLayer: layerDatabase, runEffectWorker: false, runContinuationWorker: true },
    ).pipe(
      Layer.merge(ProjectionStore.layer.pipe(Layer.provide(layerDatabase))),
      Layer.provide(
        Layer.mock(ProviderRegistry.ProviderRegistry)({
          getProviders: Effect.succeed(input.providers),
        }),
      ),
    );
    const parentThreadId = ThreadId.make(`thread:${input.name}`);

    return yield* Effect.gen(function* () {
      const orchestrator = yield* Orchestrator.OrchestratorV2;
      const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
      const outbox = yield* EffectOutbox.EffectOutboxV2;
      const settle = Effect.gen(function* () {
        for (let attempt = 0; attempt < 8; attempt++) {
          yield* worker.drain();
          yield* TestClock.adjust("1 second");
        }
      });
      yield* orchestrator.dispatch({
        type: "thread.create",
        commandId: CommandId.make("create-parent"),
        threadId: parentThreadId,
        projectId: ProjectId.make(`project:${input.name}`),
        title: "Lead",
        modelSelection: parentSelection,
        modelRouting: { mode: "auto" },
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: cwd,
        createdBy: "user",
        creationSource: "web",
      });
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make("start-parent"),
        threadId: parentThreadId,
        messageId: MessageId.make("message:start-parent"),
        text: "Delegate the work",
        attachments: [],
        dispatchMode: { type: "start_immediately" },
        createdBy: "user",
        creationSource: "web",
      });
      yield* settle;
      const parentRun = (yield* orchestrator.getThreadProjection(parentThreadId)).runs[0]!;
      yield* orchestrator.dispatch({
        type: "delegated_task.request",
        commandId: CommandId.make("delegate"),
        parentThreadId,
        parentRunId: parentRun.id,
        parentNodeId: parentRun.rootNodeId!,
        task: "Implement the change",
        modelSelection: firstSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        completionWake: "always",
        createdBy: "agent",
        creationSource: "mcp",
        ...(input.routing === undefined ? {} : { routing: input.routing }),
      });
      const taskId = (yield* orchestrator.getThreadProjection(parentThreadId)).subagents[0]!.id;
      const childThreadId = (yield* orchestrator.getThreadProjection(parentThreadId)).subagents[0]!
        .childThreadId!;
      if (input.stop !== undefined) {
        yield* settle;
        if (input.stop === "lead") {
          yield* orchestrator.dispatch({
            type: "thread.stop",
            commandId: CommandId.make("stop-lead"),
            threadId: parentThreadId,
          });
        }
        // The harness has no ThreadManagementService, so stop the child as its team stop does.
        yield* orchestrator.dispatch({
          type: "thread.stop",
          commandId: CommandId.make(`stop-lead:stop:${childThreadId}`),
          threadId: childThreadId,
          stopDelegatedTasks: false,
        });
      }
      yield* settle;
      // The lead's own turn ends, so the task's completion can wake it.
      const parentTurn = turns.find((entry) => entry.turn.threadId === parentThreadId);
      if (input.stop !== "lead" && parentTurn !== undefined) {
        const now = yield* DateTime.now;
        const providerTurnId = ProviderTurnId.make(`provider-turn:${parentTurn.turn.attemptId}`);
        yield* Queue.offer(parentTurn.events, {
          type: "provider_turn.updated",
          driver: ProviderDriverKind.make(claude),
          providerTurn: {
            id: providerTurnId,
            providerThreadId: parentTurn.turn.providerThread.id,
            nodeId: parentTurn.turn.rootNodeId,
            runAttemptId: parentTurn.turn.attemptId,
            nativeTurnRef: null,
            ordinal: parentTurn.turn.providerTurnOrdinal,
            status: "completed",
            startedAt: now,
            completedAt: now,
          },
        });
        yield* Queue.offer(parentTurn.events, {
          type: "turn.terminal",
          driver: ProviderDriverKind.make(claude),
          providerThreadId: parentTurn.turn.providerThread.id,
          providerTurnId,
          runOrdinal: parentTurn.turn.runOrdinal,
          status: "completed",
          failure: null,
          threadDisposition: "reusable",
        });
      }
      yield* settle;

      const parent = yield* orchestrator.getThreadProjection(parentThreadId);
      const child = yield* orchestrator.getThreadProjection(childThreadId);
      const store = yield* ProjectionStore.ProjectionStoreV2;
      const stored = yield* store.getThreadRecords(parentThreadId, ["subagents"]);
      const rerouteEffect = yield* outbox.get(`effect:auto-reroute:${child.runs[0]!.id}`);
      return {
        task: parent.subagents.find((row) => row.id === taskId)!,
        storedTask: stored.subagents.find((row) => row.id === taskId)!,
        childRuns: child.runs,
        childTurns: turns.filter((entry) => entry.turn.threadId === childThreadId),
        wakes: parent.messages.filter(
          (message) => message.delegatedCompletion?.taskIds.includes(taskId) === true,
        ),
        rerouteEffect,
      };
    }).pipe(Effect.provide(layerTest));
  });

it.effect("an Auto task that hits a usage limit before any work reroutes once", () =>
  Effect.gen(function* () {
    const result = yield* runAutoTask({
      name: "auto-reroute-usage-limit",
      claudeChild: "usage-limit",
      codexChild: "complete",
      providers: [claudeProvider, codexProvider],
      routing,
    });
    assert.deepEqual(
      result.childTurns.map((entry) => [entry.instanceId, entry.turn.modelSelection.model]),
      [
        [claude, "claude-standard"],
        [codex, "gpt-standard"],
      ],
    );
    assert.equal(result.task.status, "completed");
    assert.equal(result.task.providerInstanceId, codex);
    assert.equal(result.task.model, "gpt-standard");
    assert.include(result.task.routing?.reasons ?? [], "rerouted");
    assert.deepEqual(result.task.routing?.reroutedFrom, {
      providerInstanceId: claude,
      model: "claude-standard",
      reason: "usage_limit",
    });
    assert.deepEqual(result.storedTask.routing, result.task.routing);
    assert.isTrue(Option.isSome(result.rerouteEffect));
    assert.lengthOf(result.wakes, 1, "the lead hears of the task once, after the retry");
  }),
);

it.effect("an Auto task that cannot start on its provider reroutes to another", () =>
  Effect.gen(function* () {
    const result = yield* runAutoTask({
      name: "auto-reroute-start-failure",
      claudeChild: "fail-start",
      codexChild: "complete",
      providers: [claudeProvider, codexProvider],
      routing,
    });
    assert.equal(result.task.status, "completed");
    assert.equal(result.task.routing?.reroutedFrom?.providerInstanceId, claude);
    assert.equal(result.task.routing?.reroutedFrom?.reason, "provider_error");
  }),
);

it.effect("an Auto task with no other model fails with the reason and wakes the lead", () =>
  Effect.gen(function* () {
    const result = yield* runAutoTask({
      name: "auto-reroute-no-alternative",
      claudeChild: "usage-limit",
      codexChild: "complete",
      providers: [claudeProvider],
      routing,
    });
    assert.lengthOf(result.childTurns, 1);
    assert.equal(result.task.status, "failed");
    assert.isUndefined(result.task.routing?.reroutedFrom);
    assert.include(result.task.result ?? "", "Auto found no other model to retry this task on");
    assert.lengthOf(result.wakes, 1);
    assert.isTrue(Option.isNone(result.rerouteEffect));
  }),
);

it.effect("a rerouted Auto task that fails again is not rerouted a second time", () =>
  Effect.gen(function* () {
    const result = yield* runAutoTask({
      name: "auto-reroute-second-failure",
      claudeChild: "usage-limit",
      codexChild: "usage-limit",
      providers: [claudeProvider, codexProvider],
      routing,
    });
    assert.deepEqual(
      result.childTurns.map((entry) => entry.instanceId),
      [claude, codex],
    );
    assert.equal(result.task.status, "failed");
    assert.equal(result.task.routing?.reroutedFrom?.providerInstanceId, claude);
    assert.lengthOf(result.wakes, 1);
  }),
);

it.effect("an Auto task that failed after doing work is not restarted", () =>
  Effect.gen(function* () {
    const result = yield* runAutoTask({
      name: "auto-reroute-after-work",
      claudeChild: "work-then-usage-limit",
      codexChild: "complete",
      providers: [claudeProvider, codexProvider],
      routing,
    });
    assert.lengthOf(result.childTurns, 1);
    assert.equal(result.task.status, "failed");
    assert.isUndefined(result.task.routing?.reroutedFrom);
    assert.isTrue(Option.isNone(result.rerouteEffect));
  }),
);

it.effect("a task Auto did not route is never rerouted", () =>
  Effect.gen(function* () {
    const result = yield* runAutoTask({
      name: "auto-reroute-manual-target",
      claudeChild: "usage-limit",
      codexChild: "complete",
      providers: [claudeProvider, codexProvider],
    });
    assert.lengthOf(result.childTurns, 1);
    assert.equal(result.task.status, "failed");
    assert.isUndefined(result.task.routing);
  }),
);

it.effect("stopping the lead stops its Auto task without a reroute", () =>
  Effect.gen(function* () {
    const result = yield* runAutoTask({
      name: "auto-reroute-stop",
      claudeChild: "hang",
      codexChild: "complete",
      providers: [claudeProvider, codexProvider],
      routing,
      stop: "lead",
    });
    assert.lengthOf(result.childTurns, 1);
    assert.notEqual(result.task.status, "running");
    assert.isUndefined(result.task.routing?.reroutedFrom);
    assert.isTrue(Option.isNone(result.rerouteEffect));
  }),
);

it.effect("stopping one Auto agent does not reroute it", () =>
  Effect.gen(function* () {
    const result = yield* runAutoTask({
      name: "auto-reroute-stop-agent",
      claudeChild: "hang",
      codexChild: "complete",
      providers: [claudeProvider, codexProvider],
      routing,
      stop: "agent",
    });
    assert.lengthOf(result.childTurns, 1);
    assert.isUndefined(result.task.routing?.reroutedFrom);
    assert.isTrue(Option.isNone(result.rerouteEffect));
  }),
);
