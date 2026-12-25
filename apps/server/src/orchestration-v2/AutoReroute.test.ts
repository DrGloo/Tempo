import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it } from "@effect/vitest";
import { type ModelTier, type RoutingDecision } from "@drgloo/contracts/autoRouting";
import {
  CommandId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ProviderThreadId,
  ProviderTurnId,
  ThreadId,
  TurnItemId,
} from "@drgloo/contracts/baseSchemas";
import { type OrchestrationV2Command } from "@drgloo/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { type ServerProvider } from "@drgloo/contracts/server";
import type { ProviderInstance } from "@drgloo/provider-core/server/driver";
import * as IdAllocator from "@drgloo/provider-core/server/IdAllocator";
import * as ProviderAdapter from "@drgloo/provider-core/server/ProviderAdapter";
import { checkpointWorkspace } from "@drgloo/provider-testing/replayWorkspace";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { ClaudeProviderCapabilities } from "./Adapters/ClaudeAdapter.ts";
import * as EffectOutbox from "./EffectOutbox.ts";
import * as EffectWorker from "./EffectWorker.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";

const claude = ProviderInstanceId.make("claudeAgent");
const claudeWork = ProviderInstanceId.make("claudeWork");
const codex = ProviderInstanceId.make("codex");
const parentSelection = { instanceId: claude, model: "claude-frontier" };
const firstSelection = { instanceId: claude, model: "claude-standard" };

/** How a delegated child's turns go on one provider. */
type ChildTurn =
  | "fail-start"
  | "usage-limit"
  | "reasoning-then-usage-limit"
  | "work-then-usage-limit"
  | "complete"
  | "complete-then-usage-limit"
  | "hang";

type Turn = {
  readonly turn: ProviderAdapter.ProviderAdapterTurnInput;
  readonly events: Queue.Queue<ProviderAdapter.ProviderAdapterEvent>;
  readonly instanceId: ProviderInstanceId;
};

const provider = (
  instanceId: ProviderInstanceId,
  models: ReadonlyArray<{ readonly slug: string; readonly tier: ModelTier }>,
  supportedRuntimeModes?: ReadonlyArray<RuntimeMode>,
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
  ...(supportedRuntimeModes === undefined ? {} : { supportedRuntimeModes }),
  slashCommands: [],
  skills: [],
});

const claudeProvider = provider(claude, [
  { slug: "claude-frontier", tier: "frontier" },
  { slug: "claude-standard", tier: "standard" },
]);
const claudeWorkProvider = provider(claudeWork, [{ slug: "claude-standard", tier: "standard" }]);
const codexProvider = provider(codex, [{ slug: "gpt-standard", tier: "standard" }]);

const routing: RoutingDecision = {
  policy: "balanced",
  role: "implementation",
  demand: "standard",
  reasons: ["tier_match"],
  consideredCount: 2,
  filteredCount: 0,
};

const providerTurnId = (turn: Turn["turn"]) =>
  ProviderTurnId.make(`provider-turn:${turn.attemptId}`);

const providerTurn = (
  instanceId: ProviderInstanceId,
  turn: Turn["turn"],
  status: "running" | "completed" | "failed",
) =>
  Effect.map(DateTime.now, (now) => ({
    type: "provider_turn.updated" as const,
    driver: ProviderDriverKind.make(instanceId),
    providerTurn: {
      id: providerTurnId(turn),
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

/** The provider reports a usage limit for the turn. */
const failWithUsageLimit = (entry: Turn, resetAt?: string) =>
  Effect.gen(function* () {
    yield* Queue.offer(entry.events, yield* providerTurn(entry.instanceId, entry.turn, "failed"));
    yield* Queue.offer(entry.events, {
      type: "turn.terminal",
      driver: ProviderDriverKind.make(entry.instanceId),
      providerThreadId: entry.turn.providerThread.id,
      providerTurnId: providerTurnId(entry.turn),
      runOrdinal: entry.turn.runOrdinal,
      failureItemOrdinal: 2,
      status: "failed",
      failure: {
        class: "usage_limit",
        message: "Plan limit reached.",
        code: null,
        retryable: null,
        ...(resetAt === undefined ? {} : { resetAt }),
      },
      threadDisposition: "reusable",
    });
  });

const finishTurn = (entry: Turn, status: "completed" | "interrupted") =>
  Effect.gen(function* () {
    yield* Queue.offer(
      entry.events,
      yield* providerTurn(
        entry.instanceId,
        entry.turn,
        status === "completed" ? "completed" : "failed",
      ),
    );
    yield* Queue.offer(entry.events, {
      type: "turn.terminal",
      driver: ProviderDriverKind.make(entry.instanceId),
      providerThreadId: entry.turn.providerThread.id,
      providerTurnId: providerTurnId(entry.turn),
      runOrdinal: entry.turn.runOrdinal,
      status,
      failure: null,
      threadDisposition: "reusable",
    });
  });

const makeAdapter = (input: {
  readonly instanceId: ProviderInstanceId;
  readonly cwd: string;
  readonly child: ChildTurn;
  readonly turns: Array<Turn>;
}): ProviderAdapter.ProviderAdapter["Service"] => {
  const { instanceId } = input;
  const driver = ProviderDriverKind.make(instanceId);
  return {
    instanceId,
    driver,
    getCapabilities: () => Effect.succeed(ClaudeProviderCapabilities),
    planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
    openSession: (session) =>
      Effect.gen(function* () {
        const now = yield* DateTime.now;
        const events = yield* Queue.unbounded<ProviderAdapter.ProviderAdapterEvent>();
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
            capabilities: ClaudeProviderCapabilities,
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
              const earlierChildTurns = input.turns.filter(
                (candidate) =>
                  candidate.instanceId === instanceId && candidate.turn.threadId === turn.threadId,
              ).length;
              input.turns.push(entry);
              yield* Queue.offer(events, yield* providerTurn(instanceId, turn, "running"));
              if (!IdAllocator.isDelegatedTaskThread(turn.threadId)) return;
              const child =
                input.child === "complete-then-usage-limit"
                  ? earlierChildTurns === 0
                    ? "complete"
                    : "usage-limit"
                  : input.child;
              if (child === "reasoning-then-usage-limit" || child === "work-then-usage-limit") {
                const at = yield* DateTime.now;
                const base = {
                  threadId: turn.threadId,
                  runId: turn.runId,
                  nodeId: turn.rootNodeId,
                  providerThreadId: turn.providerThread.id,
                  providerTurnId: providerTurnId(turn),
                  nativeItemRef: null,
                  parentItemId: null,
                  ordinal: 1,
                  status: "completed" as const,
                  title: null,
                  startedAt: at,
                  completedAt: at,
                  updatedAt: at,
                };
                yield* Queue.offer(events, {
                  type: "turn_item.updated",
                  driver,
                  turnItem:
                    child === "reasoning-then-usage-limit"
                      ? {
                          ...base,
                          id: TurnItemId.make(`item:reasoning:${turn.attemptId}`),
                          type: "reasoning",
                          text: "Reading the code",
                          streaming: false,
                        }
                      : {
                          ...base,
                          id: TurnItemId.make(`item:answer:${turn.attemptId}`),
                          type: "assistant_message",
                          messageId: MessageId.make(`message:answer:${turn.attemptId}`),
                          text: "I changed the handler.",
                          streaming: false,
                        },
                });
              }
              if (
                child === "usage-limit" ||
                child === "reasoning-then-usage-limit" ||
                child === "work-then-usage-limit"
              ) {
                yield* failWithUsageLimit(entry);
              }
              if (child === "complete") yield* finishTurn(entry, "completed");
            }),
          steerTurn: () => Effect.die("unused"),
          // A provider can report its rate limit while Tempo is stopping the turn.
          interruptTurn: ({ providerTurnId: interrupted }) =>
            Effect.gen(function* () {
              const entry = input.turns.find(
                (candidate) =>
                  candidate.instanceId === instanceId &&
                  providerTurnId(candidate.turn) === interrupted,
              );
              if (entry === undefined) return;
              if (IdAllocator.isDelegatedTaskThread(entry.turn.threadId)) {
                yield* failWithUsageLimit(entry);
              } else {
                yield* finishTurn(entry, "interrupted");
              }
            }),
          respondToRuntimeRequest: () => Effect.die("unused"),
          readThreadSnapshot: () => Effect.die("unused"),
          rollbackThread: () => Effect.die("unused"),
          forkThread: ({ sourceProviderThread, targetThreadId }) =>
            Effect.succeed({
              ...sourceProviderThread,
              id: ProviderThreadId.make(`provider-thread:${instanceId}:${targetThreadId}`),
              appThreadId: targetThreadId,
              nativeThreadRef: { driver, nativeId: `native:${targetThreadId}`, strength: "strong" },
              firstRunOrdinal: null,
              lastRunOrdinal: null,
            }),
        };
      }),
  };
};

type AutoLeadInput = {
  readonly name: string;
  readonly children: Partial<Record<ProviderInstanceId, ChildTurn>>;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly credentialPeers?: Partial<Record<ProviderInstanceId, ReadonlyArray<ProviderInstanceId>>>;
  readonly maxConcurrentAgents?: number;
  /** Runs inside a reroute decision, under the parent's lock, before it is written. */
  readonly withReview?: boolean;
  readonly duringReroute?: Effect.Effect<void>;
};

type DelegateOptions = {
  readonly routing?: RoutingDecision | undefined;
  readonly workspaceStrategy?: { readonly type: "worktree"; readonly baseRef: string };
};

/** Starts the Auto lead's turn and returns what tests drive it with. */
const startAutoLead = (input: AutoLeadInput, cwd: string, turns: Array<Turn>) =>
  Effect.gen(function* () {
    const parentThreadId = ThreadId.make(`thread:${input.name}`);
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
    const outbox = yield* EffectOutbox.EffectOutboxV2;
    const store = yield* ProjectionStore.ProjectionStoreV2;
    /** Lets provider events land without running outbox effects. */
    const settleEvents = Effect.gen(function* () {
      for (let attempt = 0; attempt < 8; attempt++) yield* TestClock.adjust("1 second");
    });
    /** Lets provider events land and runs every outbox effect. */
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
      text: input.withReview ? "Implement a sidebar" : "Delegate the work",
      attachments: [],
      dispatchMode: { type: "start_immediately" },
      createdBy: "user",
      creationSource: "web",
    });
    yield* settle;
    const delegateCommand = (name: string) =>
      Effect.gen(function* () {
        const parentRun = (yield* orchestrator.getThreadProjection(parentThreadId)).runs.at(-1)!;
        return {
          type: "delegated_task.request",
          commandId: CommandId.make(`delegate-${name}`),
          parentThreadId,
          parentRunId: parentRun.id,
          parentNodeId: parentRun.rootNodeId!,
          task: `Implement ${name}`,
          modelSelection: firstSelection,
          runtimeMode: "full-access",
          interactionMode: "default",
          completionWake: "always",
          createdBy: "agent",
          creationSource: "mcp",
        } satisfies Extract<OrchestrationV2Command, { readonly type: "delegated_task.request" }>;
      });
    const delegate = (name: string, options: DelegateOptions = {}) =>
      Effect.gen(function* () {
        const result = yield* orchestrator.dispatch({
          ...(yield* delegateCommand(name)),
          ...(options.routing === undefined ? {} : { routing: options.routing }),
          ...(options.workspaceStrategy === undefined
            ? {}
            : { workspaceStrategy: options.workspaceStrategy }),
        });
        const task = result.storedEvents.flatMap((stored) =>
          stored.event.type === "subagent.updated" ? [stored.event.payload] : [],
        )[0]!;
        return { taskId: task.id, childThreadId: task.childThreadId! };
      });
    const finishLead = Effect.gen(function* () {
      const parentTurn = turns.find((entry) => entry.turn.threadId === parentThreadId);
      if (parentTurn !== undefined) yield* finishTurn(parentTurn, "completed");
      yield* settle;
    });
    return {
      orchestrator,
      outbox,
      store,
      parentThreadId,
      turns,
      settle,
      settleEvents,
      delegate,
      delegateCommand,
      finishLead,
    };
  });

type AutoLead = Effect.Success<ReturnType<typeof startAutoLead>>;

/** An Auto lead with a running turn and the adapters its delegated tasks run on. */
const withAutoLead = <A, E>(
  input: AutoLeadInput,
  body: (lead: AutoLead) => Effect.Effect<A, E, Orchestrator.OrchestratorV2>,
) =>
  Effect.gen(function* () {
    const cwd = yield* checkpointWorkspace(input.name);
    const turns: Array<Turn> = [];
    const adapters = Object.entries(input.children).map(([instanceId, child]) =>
      makeAdapter({ instanceId: ProviderInstanceId.make(instanceId), cwd, child: child!, turns }),
    );
    const layerDatabase = SqlitePersistence.layerMemory;
    const layerRegistry = Layer.succeed(
      ProviderAdapterRegistry.ProviderAdapterRegistryV2,
      ProviderAdapterRegistry.ProviderAdapterRegistryV2.of({
        get: (instanceId) => {
          const adapter = adapters.find((candidate) => candidate.instanceId === instanceId);
          return adapter === undefined
            ? Effect.fail(
                new ProviderAdapterRegistry.ProviderAdapterRegistryLookupError({ instanceId }),
              )
            : Effect.succeed(adapter);
        },
        list: () => Effect.succeed(adapters.map((adapter) => adapter.instanceId)),
        credentialPeers: (instanceId) =>
          (input.duringReroute ?? Effect.void).pipe(
            Effect.as(input.credentialPeers?.[instanceId] ?? []),
          ),
      }),
    );
    const layerTest = ProviderReplayHarness.layerWithRegistry({ name: input.name }, layerRegistry, {
      databaseLayer: layerDatabase,
      runEffectWorker: false,
      providers: Effect.succeed(input.providers),
      ...(input.withReview
        ? {
            providerInstances: {
              getInstance: () => Effect.undefined,
              listInstances: Effect.succeed([
                {
                  instanceId: claude,
                  textGeneration: { generateAutoReview: () => Effect.die("unused") },
                } as unknown as ProviderInstance,
              ]),
            },
          }
        : {}),
      serverSettings: {
        // A second Claude account is configured; unconfigured extra instances start disabled.
        providerInstances: {
          [claudeWork]: { driver: ProviderDriverKind.make("claudeAgent"), enabled: true },
        },
        ...(input.maxConcurrentAgents === undefined
          ? {}
          : { autoMode: { maxConcurrentAgents: input.maxConcurrentAgents } }),
      },
    }).pipe(
      Layer.merge(
        ProjectionStore.layer.pipe(
          Layer.provide(layerDatabase),
          Layer.provide(NodeCrypto.layerDigest),
        ),
      ),
      Layer.provide(
        Layer.mock(ProviderRegistry.ProviderRegistry)({
          getProviders: Effect.succeed(input.providers),
        }),
      ),
    );
    return yield* startAutoLead(input, cwd, turns).pipe(
      Effect.flatMap(body),
      Effect.provide(layerTest),
    );
  });

const readTask = (
  lead: AutoLead,
  task: { readonly taskId: string; readonly childThreadId: ThreadId },
) =>
  Effect.gen(function* () {
    const parent = yield* lead.orchestrator.getThreadProjection(lead.parentThreadId);
    const child = yield* lead.orchestrator.getThreadProjection(task.childThreadId);
    const stored = yield* lead.store.getThreadRecords(lead.parentThreadId, ["subagents"]);
    return {
      task: parent.subagents.find((row) => row.id === task.taskId)!,
      storedTask: stored.subagents.find((row) => row.id === task.taskId)!,
      child,
      childTurns: lead.turns.filter((entry) => entry.turn.threadId === task.childThreadId),
      wakes: parent.messages.filter(
        (message) => message.delegatedCompletion?.taskIds.includes(task.taskId as never) === true,
      ),
      rerouteEffect: yield* lead.outbox.get(`effect:auto-reroute:${child.runs[0]!.id}`),
    };
  });

const childTurn = (lead: AutoLead, task: { readonly childThreadId: ThreadId }) =>
  lead.turns.find((entry) => entry.turn.threadId === task.childThreadId)!;

const runAutoTask = (input: {
  readonly name: string;
  readonly claudeChild: ChildTurn;
  readonly codexChild: ChildTurn;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly routing?: RoutingDecision | undefined;
  readonly stop?: "lead" | "agent";
}) =>
  withAutoLead(
    {
      name: input.name,
      children: { [claude]: input.claudeChild, [codex]: input.codexChild },
      providers: input.providers,
    },
    (lead) =>
      Effect.gen(function* () {
        const delegated = yield* lead.delegate("task", { routing: input.routing });
        if (input.stop !== undefined) {
          yield* lead.settle;
          if (input.stop === "lead") {
            yield* lead.orchestrator.dispatch({
              type: "thread.stop",
              commandId: CommandId.make("stop-lead"),
              threadId: lead.parentThreadId,
            });
          }
          // The harness has no ThreadManagementService, so stop the child as its team stop does.
          yield* lead.orchestrator.dispatch({
            type: "thread.stop",
            commandId: CommandId.make(`stop-lead:stop:${delegated.childThreadId}`),
            threadId: delegated.childThreadId,
            stopDelegatedTasks: false,
          });
        }
        yield* lead.settle;
        // The lead's own turn ends, so the task's completion can wake it.
        if (input.stop !== "lead") yield* lead.finishLead;
        return yield* readTask(lead, delegated);
      }),
  );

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
    assert.equal(result.task.routing?.reroutedFrom?.reason, "provider_unavailable");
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

it.effect("reasoning before the failure is not work, so the task still reroutes", () =>
  Effect.gen(function* () {
    const result = yield* runAutoTask({
      name: "auto-reroute-after-reasoning",
      claudeChild: "reasoning-then-usage-limit",
      codexChild: "complete",
      providers: [claudeProvider, codexProvider],
      routing,
    });
    assert.equal(result.task.status, "completed");
    assert.equal(result.task.providerInstanceId, codex);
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
    assert.include(result.task.result ?? "", "I changed the handler.");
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

it.effect("a reroute skips instances that share the failed instance's credential", () =>
  withAutoLead(
    {
      name: "auto-reroute-credential-peer",
      children: { [claude]: "usage-limit", [claudeWork]: "complete", [codex]: "complete" },
      // claudeWork would win on order alone; it shares claude's sign-in and so its limit.
      providers: [claudeProvider, claudeWorkProvider, codexProvider],
      credentialPeers: { [claude]: [claudeWork] },
    },
    (lead) =>
      Effect.gen(function* () {
        const delegated = yield* lead.delegate("task", { routing });
        yield* lead.settle;
        const { task, childTurns } = yield* readTask(lead, delegated);
        assert.deepEqual(
          childTurns.map((entry) => entry.instanceId),
          [claude, codex],
        );
        assert.equal(task.providerInstanceId, codex);
      }),
  ),
);

it.effect("a rerouted review stays independent of the sibling it reviews", () =>
  withAutoLead(
    {
      name: "auto-reroute-review",
      children: { [claude]: "usage-limit", [claudeWork]: "complete", [codex]: "complete" },
      // codex wins on order alone, so only the recorded author keeps the review off it.
      providers: [claudeProvider, codexProvider, claudeWorkProvider],
    },
    (lead) =>
      Effect.gen(function* () {
        const delegated = yield* lead.delegate("review", {
          routing: {
            ...routing,
            role: "review",
            authorModel: { providerInstanceId: codex, model: "gpt-standard" },
          },
        });
        yield* lead.settle;
        const { task } = yield* readTask(lead, delegated);
        assert.equal(task.providerInstanceId, claudeWork);
        assert.deepEqual(task.routing?.authorModel, {
          providerInstanceId: codex,
          model: "gpt-standard",
        });
      }),
  ),
);

it.effect("a reroute steps the child's runtime mode down to what the new provider offers", () =>
  withAutoLead(
    {
      name: "auto-reroute-runtime-mode",
      children: { [claude]: "usage-limit", [codex]: "complete" },
      providers: [
        claudeProvider,
        provider(
          codex,
          [{ slug: "gpt-standard", tier: "standard" }],
          ["approval-required", "auto-accept-edits"],
        ),
      ],
    },
    (lead) =>
      Effect.gen(function* () {
        const delegated = yield* lead.delegate("task", { routing });
        yield* lead.settle;
        const { task, child } = yield* readTask(lead, delegated);
        assert.equal(task.providerInstanceId, codex);
        assert.equal(child.thread.runtimeMode, "auto-accept-edits");
        assert.equal(child.thread.interactionMode, "default");
      }),
  ),
);

it.effect("a task whose worktree preparation fails is not rerouted", () =>
  withAutoLead(
    {
      name: "auto-reroute-workspace-preparation",
      children: { [claude]: "complete", [codex]: "complete" },
      providers: [claudeProvider, codexProvider],
    },
    (lead) =>
      Effect.gen(function* () {
        const delegated = yield* lead.delegate("task", {
          routing,
          workspaceStrategy: { type: "worktree", baseRef: "HEAD" },
        });
        const child = yield* lead.orchestrator.getThreadProjection(delegated.childThreadId);
        yield* lead.orchestrator.dispatch({
          type: "prepared-run.fail",
          commandId: CommandId.make("prepare-fail"),
          threadId: delegated.childThreadId,
          runId: child.runs[0]!.id,
          failure: { class: "provider_error", message: "git failed", code: null, retryable: null },
        });
        yield* lead.settle;
        const result = yield* readTask(lead, delegated);
        assert.lengthOf(result.childTurns, 0);
        assert.isUndefined(result.task.routing?.reroutedFrom);
        assert.isTrue(Option.isNone(result.rerouteEffect));
      }),
  ),
);

it.effect(
  "a review timeout racing Stop and child recovery cannot refund a start or duplicate a wake",
  () =>
    withAutoLead(
      {
        name: "auto-review-child-recovery",
        children: { [claude]: "hang", [codex]: "complete" },
        providers: [claudeProvider, codexProvider],
        withReview: true,
        maxConcurrentAgents: 2,
      },
      (lead) =>
        Effect.gen(function* () {
          const threadId = lead.parentThreadId;
          const read = lead.orchestrator
            .getThreadProjection(threadId)
            .pipe(Effect.map((p) => p.runs[0]!));
          const owner = yield* read;
          assert.equal(owner.routing?.review?.slots[0]?.id, "judge");
          const slot = {
            threadId,
            runId: owner.id,
            slot: "judge",
            requestDigest: "judge",
          } as const;
          yield* lead.orchestrator.dispatch({
            ...slot,
            type: "run.auto-review.reserve",
            commandId: CommandId.make("judge-start"),
            callerAttemptId: owner.activeAttemptId!,
            draftDigest: "draft",
            materialBytes: 20,
          });
          const child = yield* lead.delegate("work", { routing });
          yield* lead.settle;
          yield* failWithUsageLimit(childTurn(lead, child));
          yield* lead.settleEvents;
          assert.isTrue(Option.isSome((yield* readTask(lead, child)).rerouteEffect));
          yield* TestClock.adjust("2 minutes");
          yield* lead.orchestrator.recoverDelegatedTasks;
          yield* lead.settle;
          const result = yield* readTask(lead, child);
          assert.equal(result.task.status, "completed");
          assert.lengthOf(result.childTurns, 2);
          const observe = lead.orchestrator.dispatch({
            type: "delegated_task.completion-delivery.acknowledge",
            commandId: CommandId.make("observe-result"),
            parentThreadId: threadId,
            taskId: child.taskId,
            observedByRunId: owner.id,
          });
          yield* Effect.all(
            [
              observe,
              observe,
              lead.orchestrator.dispatch({
                ...slot,
                type: "run.auto-review.settle",
                commandId: CommandId.make("late-judge"),
                outcome: { type: "result", verdict: "rejected", findings: 1 },
              }),
              lead.orchestrator.dispatch({
                type: "thread.stop",
                commandId: CommandId.make("stop-review"),
                threadId,
              }),
            ],
            { concurrency: "unbounded" },
          );
          yield* lead.settle;
          yield* lead.orchestrator.recoverDelegatedTasks;
          yield* lead.settle;
          const final = yield* read;
          assert.equal(final.routing?.review?.starts, 1);
          assert.equal(final.routing?.review?.slots[0]?.state, "timed_out");
          assert.isUndefined(final.routing?.review?.slots[0]?.verdict);
          const settled = yield* readTask(lead, child);
          assert.lengthOf(settled.wakes, 1);
          const parent = yield* lead.orchestrator.getThreadProjection(threadId);
          assert.lengthOf(parent.runs, 1);
          assert.equal(final.status, "interrupted");
          assert.equal(final.delegatedCompletion?.disposition, "stopped");
          assert.isNull(final.delegatedCompletion?.delivery);
          assert.include(["acknowledged", "disposed"], settled.task.completionDelivery?.state);
          assert.equal(lead.turns.filter((entry) => entry.turn.threadId === threadId).length, 1);
          assert.lengthOf(settled.childTurns, 2);
        }),
    ),
);

it.effect("a reroute committed before a restart resumes instead of reporting the failure", () =>
  withAutoLead(
    {
      name: "auto-reroute-restart",
      children: { [claude]: "hang", [codex]: "complete" },
      providers: [claudeProvider, codexProvider],
    },
    (lead) =>
      Effect.gen(function* () {
        const delegated = yield* lead.delegate("task", { routing });
        yield* lead.settle;
        yield* failWithUsageLimit(childTurn(lead, delegated));
        yield* lead.settleEvents;
        // Boot recovery runs before the outbox replays the reroute.
        yield* lead.orchestrator.recoverDelegatedTasks;
        const pending = yield* readTask(lead, delegated);
        assert.notEqual(pending.task.status, "failed");
        assert.isNull(pending.task.result);
        assert.isTrue(Option.isSome(pending.rerouteEffect));
        yield* lead.finishLead;
        const result = yield* readTask(lead, delegated);
        assert.equal(result.task.status, "completed");
        assert.equal(result.task.providerInstanceId, codex);
        assert.lengthOf(result.wakes, 1);
      }),
  ),
);

it.effect("a cancel that lands before the reroute starts nothing and ends the task cancelled", () =>
  withAutoLead(
    {
      name: "auto-reroute-cancel",
      children: { [claude]: "hang", [codex]: "complete" },
      providers: [claudeProvider, codexProvider],
    },
    (lead) =>
      Effect.gen(function* () {
        const delegated = yield* lead.delegate("task", { routing });
        yield* lead.settle;
        yield* failWithUsageLimit(childTurn(lead, delegated));
        yield* lead.settleEvents;
        // task_cancel disposes the task's completion delivery and stops its child.
        yield* lead.orchestrator.dispatch({
          type: "delegated_task.completion-delivery.dispose",
          commandId: CommandId.make("cancel-delivery"),
          parentThreadId: lead.parentThreadId,
          taskId: delegated.taskId as never,
        });
        yield* lead.orchestrator.dispatch({
          type: "thread.stop",
          commandId: CommandId.make("cancel-child"),
          threadId: delegated.childThreadId,
          stopDelegatedTasks: false,
        });
        yield* lead.finishLead;
        const result = yield* readTask(lead, delegated);
        assert.lengthOf(result.childTurns, 1);
        assert.lengthOf(result.child.runs, 1);
        assert.equal(result.task.status, "cancelled");
        assert.lengthOf(result.wakes, 0);
      }),
  ),
);

it.effect("a failed run Auto rerouted is not armed for usage-limit auto-resume", () =>
  withAutoLead(
    {
      name: "auto-reroute-limit-recovery",
      children: { [claude]: "hang", [codex]: "hang" },
      providers: [claudeProvider, codexProvider],
    },
    (lead) =>
      Effect.gen(function* () {
        const delegated = yield* lead.delegate("task", { routing });
        yield* lead.settle;
        yield* failWithUsageLimit(childTurn(lead, delegated), "2099-01-01T00:00:00.000Z");
        yield* lead.settleEvents;
        const failedRunId = (yield* lead.orchestrator.getThreadProjection(delegated.childThreadId))
          .runs[0]!.id;
        yield* lead.orchestrator.autoArmLimitRecovery({
          commandId: CommandId.make("limit-arm"),
          threadId: delegated.childThreadId,
          limitRecovery: {
            runId: failedRunId,
            resetAt: "2099-01-01T00:00:00.000Z",
            autoResume: true,
            snooze: false,
          },
        });
        const child = yield* lead.orchestrator.getThreadProjection(delegated.childThreadId);
        assert.equal(child.thread.limitRecovery?.autoResume, false);
      }),
  ),
);

it.effect("a limit sweep that beats the reroute decision does not arm auto-resume", () =>
  Effect.gen(function* () {
    const reached = yield* Deferred.make<void>();
    const release = yield* Deferred.make<void>();
    return yield* withAutoLead(
      {
        name: "auto-reroute-limit-race",
        children: { [claude]: "hang", [codex]: "hang" },
        providers: [claudeProvider, codexProvider],
        duringReroute: Deferred.succeed(reached, undefined).pipe(
          Effect.andThen(Deferred.await(release)),
        ),
      },
      (lead) =>
        Effect.gen(function* () {
          const delegated = yield* lead.delegate("task", { routing });
          yield* lead.settle;
          yield* failWithUsageLimit(childTurn(lead, delegated), "2099-01-01T00:00:00.000Z");
          yield* Deferred.await(reached);
          const failedRunId = (yield* lead.orchestrator.getThreadProjection(
            delegated.childThreadId,
          )).runs[0]!.id;
          yield* lead.orchestrator.autoArmLimitRecovery({
            commandId: CommandId.make("limit-arm-early"),
            threadId: delegated.childThreadId,
            limitRecovery: {
              runId: failedRunId,
              resetAt: "2099-01-01T00:00:00.000Z",
              autoResume: true,
              snooze: false,
            },
          });
          const child = yield* lead.orchestrator.getThreadProjection(delegated.childThreadId);
          assert.equal(child.thread.limitRecovery?.autoResume, false);
          yield* Deferred.succeed(release, undefined);
          yield* lead.settleEvents;
          assert.isTrue(Option.isSome((yield* readTask(lead, delegated)).rerouteEffect));
        }),
    );
  }),
);

it.effect("a follow-up on a routed child carries no routing and is not rerouted", () =>
  withAutoLead(
    {
      name: "auto-reroute-follow-up",
      children: { [claude]: "complete-then-usage-limit", [codex]: "complete" },
      providers: [claudeProvider, codexProvider],
    },
    (lead) =>
      Effect.gen(function* () {
        const delegated = yield* lead.delegate("task", { routing });
        yield* lead.settle;
        assert.equal((yield* readTask(lead, delegated)).task.status, "completed");
        yield* lead.orchestrator.dispatch({
          type: "message.dispatch",
          commandId: CommandId.make("follow-up"),
          threadId: delegated.childThreadId,
          messageId: MessageId.make("message:follow-up"),
          senderThreadId: lead.parentThreadId,
          text: "Also cover the edge case",
          attachments: [],
          dispatchMode: { type: "start_immediately" },
          createdBy: "agent",
          creationSource: "mcp",
        });
        yield* lead.settle;
        const parent = yield* lead.orchestrator.getThreadProjection(lead.parentThreadId);
        const followUp = parent.subagents.find(
          (task) => task.id !== delegated.taskId && task.childThreadId === delegated.childThreadId,
        );
        assert.isDefined(followUp);
        assert.isUndefined(followUp.routing);
        assert.equal(followUp.status, "failed");
        const child = yield* lead.orchestrator.getThreadProjection(delegated.childThreadId);
        assert.deepEqual(
          child.runs.map((run) => run.modelSelection.instanceId),
          [claude, claude],
        );
        assert.isTrue(
          Option.isNone(yield* lead.outbox.get(`effect:auto-reroute:${child.runs[1]!.id}`)),
        );
      }),
  ),
);

it.effect("parallel delegations fill only the free Auto slots", () =>
  withAutoLead(
    {
      name: "auto-cap-parallel",
      children: { [claude]: "hang", [codex]: "hang" },
      providers: [claudeProvider, codexProvider],
      maxConcurrentAgents: 3,
    },
    (lead) =>
      Effect.gen(function* () {
        yield* lead.delegate("first");
        const commands = yield* Effect.forEach(["a", "b", "c", "d"], lead.delegateCommand);
        const exits = yield* Effect.forEach(
          commands,
          (command) => Effect.exit(lead.orchestrator.dispatch(command)),
          { concurrency: "unbounded" },
        );
        assert.lengthOf(exits.filter(Exit.isSuccess), 2);
        const refusals = exits.flatMap((exit) =>
          Exit.isFailure(exit) ? [Exit.findErrorOption(exit)] : [],
        );
        assert.lengthOf(refusals, 2);
        for (const refusal of refusals) {
          assert.equal(Option.getOrUndefined(refusal)?._tag, "OrchestratorAutoTeamFullError");
        }
        const parent = yield* lead.orchestrator.getThreadProjection(lead.parentThreadId);
        assert.lengthOf(parent.subagents, 3);
        yield* lead.settle;

        // A refused call recorded no rejection, so the same request starts once a slot frees.
        const refused = commands[exits.findIndex(Exit.isFailure)]!;
        yield* finishTurn(
          childTurn(lead, { childThreadId: parent.subagents[0]!.childThreadId! }),
          "completed",
        );
        yield* lead.settle;
        yield* lead.orchestrator.dispatch(refused);
        const after = yield* lead.orchestrator.getThreadProjection(lead.parentThreadId);
        assert.lengthOf(after.subagents, 4);
      }),
  ),
);

it.effect(
  "a task in a linked environment takes an Auto slot and is refused when none is free",
  () =>
    withAutoLead(
      {
        name: "auto-cap-remote",
        children: { [claude]: "hang", [codex]: "hang" },
        providers: [claudeProvider, codexProvider],
        maxConcurrentAgents: 2,
      },
      (lead) =>
        Effect.gen(function* () {
          yield* lead.delegate("local");
          const remoteRequest = (name: string) =>
            Effect.gen(function* () {
              const { parentRunId, parentNodeId } = yield* lead.delegateCommand(name);
              return {
                type: "delegated_task.remote.request" as const,
                commandId: CommandId.make(`remote-${name}`),
                parentThreadId: lead.parentThreadId,
                parentRunId,
                parentNodeId,
                task: `Run ${name} there`,
                driver: ProviderDriverKind.make("remote"),
                modelSelection: { instanceId: codex, model: "gpt-standard" },
                remoteChild: {
                  environmentId: EnvironmentId.make("environment:box"),
                  threadId: ThreadId.make(`thread:box:${name}`),
                  label: "Box",
                },
                completionWake: "always" as const,
              };
            });
          yield* lead.orchestrator.dispatch(yield* remoteRequest("first"));
          const refusal = yield* lead.orchestrator
            .dispatch(yield* remoteRequest("second"))
            .pipe(Effect.flip);
          assert.equal(refusal._tag, "OrchestratorAutoTeamFullError");
          const local = yield* lead.orchestrator
            .dispatch(yield* lead.delegateCommand("local-extra"))
            .pipe(Effect.flip);
          assert.equal(local._tag, "OrchestratorAutoTeamFullError");
          const parent = yield* lead.orchestrator.getThreadProjection(lead.parentThreadId);
          assert.lengthOf(parent.subagents, 2);
        }),
    ),
);

it.effect("a fork of an Auto thread with a full team can still delegate", () =>
  withAutoLead(
    {
      name: "auto-cap-fork",
      children: { [claude]: "hang", [codex]: "hang" },
      providers: [claudeProvider, codexProvider],
      maxConcurrentAgents: 1,
    },
    (lead) =>
      Effect.gen(function* () {
        yield* lead.delegate("source-task");
        yield* lead.finishLead;
        const forkThreadId = ThreadId.make("thread:auto-cap-fork:fork");
        yield* lead.orchestrator.dispatch({
          type: "thread.fork",
          commandId: CommandId.make("fork-lead"),
          sourceThreadId: lead.parentThreadId,
          targetThreadId: forkThreadId,
          sourcePoint: { type: "latest_stable" },
          createdBy: "user",
          creationSource: "web",
        });
        yield* lead.orchestrator.dispatch({
          type: "message.dispatch",
          commandId: CommandId.make("start-fork"),
          threadId: forkThreadId,
          messageId: MessageId.make("message:start-fork"),
          text: "Delegate more work",
          attachments: [],
          dispatchMode: { type: "start_immediately" },
          createdBy: "user",
          creationSource: "web",
        });
        yield* lead.settle;
        const forkRun = (yield* lead.orchestrator.getThreadProjection(forkThreadId)).runs.at(-1)!;
        yield* lead.orchestrator.dispatch({
          ...(yield* lead.delegateCommand("fork-task")),
          parentThreadId: forkThreadId,
          parentRunId: forkRun.id,
          parentNodeId: forkRun.rootNodeId!,
        });
        const fork = yield* lead.orchestrator.getThreadProjection(forkThreadId);
        assert.equal(fork.thread.modelRouting?.mode, "auto");
        assert.lengthOf(fork.subagents, 1);
        // The source's own team stays full.
        const refusal = yield* lead.orchestrator
          .dispatch(yield* lead.delegateCommand("source-extra"))
          .pipe(Effect.flip);
        assert.equal(refusal._tag, "OrchestratorAutoTeamFullError");
      }),
  ),
);

it.effect("a retried delegation replays its task even when the team is full", () =>
  withAutoLead(
    {
      name: "auto-cap-retry",
      children: { [claude]: "hang", [codex]: "hang" },
      providers: [claudeProvider, codexProvider],
      maxConcurrentAgents: 1,
    },
    (lead) =>
      Effect.gen(function* () {
        const command = yield* lead.delegateCommand("only");
        yield* lead.orchestrator.dispatch({ ...command, routing });
        const replay = yield* lead.orchestrator.dispatch({
          ...command,
          modelSelection: { instanceId: codex, model: "gpt-standard" },
        });
        assert.isTrue(replay.replayed === true);
        const parent = yield* lead.orchestrator.getThreadProjection(lead.parentThreadId);
        assert.lengthOf(parent.subagents, 1);
        assert.equal(parent.subagents[0]!.model, "claude-standard");
        assert.deepEqual(parent.subagents[0]!.routing, routing);
      }),
  ),
);
