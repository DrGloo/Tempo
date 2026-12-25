import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it } from "@effect/vitest";
import { type AutoRouteBlockedResult, type RoutingDecision } from "@drgloo/contracts/autoRouting";
import {
  CommandId,
  EventId,
  MessageId,
  NodeId,
  ProjectId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@drgloo/contracts/baseSchemas";
import {
  ORCHESTRATION_V2_AUTO_ROUTING_BLOCKED_FAILURE_CODE,
  OrchestrationV2DomainEventJson,
} from "@drgloo/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { CodexProviderCapabilities } from "./Adapters/CodexAdapterSupport.ts";
import * as EffectOutbox from "./EffectOutbox.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import type * as ProviderAdapter from "@drgloo/provider-core/server/ProviderAdapter";

const instanceId = ProviderInstanceId.make("codex");
const driver = ProviderDriverKind.make("codex");
const modelSelection = { instanceId, model: "gpt-5.1-codex" };
const adapter = {
  instanceId,
  driver,
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
  openSession: () => Effect.die("No provider process needed for routing controls"),
} as ProviderAdapter.ProviderAdapter["Service"];
const layerDatabase = SqlitePersistence.layerMemory;
const layerTest = Layer.mergeAll(
  layerDatabase,
  ProjectionStore.layer.pipe(Layer.provide(layerDatabase), Layer.provide(NodeCrypto.layerDigest)),
  EffectOutbox.layer.pipe(Layer.provide(layerDatabase)),
  ProviderReplayHarness.layerWithRegistry(
    { name: "model-routing" },
    ProviderAdapterRegistry.layerFromAdapters([adapter]),
    { databaseLayer: layerDatabase, runEffectWorker: false },
  ),
);

const encodeEventJson = Schema.encodeEffect(OrchestrationV2DomainEventJson);
const decodeEventJson = Schema.decodeUnknownEffect(OrchestrationV2DomainEventJson);

const decision: RoutingDecision = {
  policy: "balanced",
  role: "lead",
  demand: "deep",
  reasons: ["tier_match", "usage_headroom"],
  consideredCount: 3,
  filteredCount: 1,
};

const blocked: AutoRouteBlockedResult = {
  status: "blocked",
  policy: "balanced",
  role: "lead",
  demand: "deep",
  reasons: ["no_qualifying_candidates"],
  consideredCount: 2,
  filteredCount: 2,
  filtered: [
    { providerInstanceId: instanceId, driver, model: "gpt-5.1-codex", reason: "exhausted" },
    {
      providerInstanceId: ProviderInstanceId.make("claude"),
      driver: ProviderDriverKind.make("claude"),
      reason: "unauthenticated",
    },
  ],
};

const createThread = (threadId: ThreadId, modelRouting?: { readonly mode: "auto" }) =>
  Effect.gen(function* () {
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    yield* orchestrator.dispatch({
      type: "thread.create",
      commandId: CommandId.make(`create:${threadId}`),
      threadId,
      projectId: ProjectId.make("project:model-routing"),
      title: "Routing",
      modelSelection,
      ...(modelRouting === undefined ? {} : { modelRouting }),
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      createdBy: "user",
      creationSource: "web",
    });
  });

it.effect("thread.create carries Auto into the stored thread and its shell", () =>
  Effect.gen(function* () {
    const projections = yield* ProjectionStore.ProjectionStoreV2;
    const threadId = ThreadId.make("thread:create-auto");
    yield* createThread(threadId, { mode: "auto" });
    assert.deepEqual((yield* projections.getThread(threadId)).modelRouting, { mode: "auto" });
    assert.deepEqual((yield* projections.getThreadShell(threadId))?.modelRouting, {
      mode: "auto",
    });
  }).pipe(Effect.provide(layerTest)),
);

it.effect("setting and clearing Auto keeps the concrete model selection", () =>
  Effect.gen(function* () {
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const projections = yield* ProjectionStore.ProjectionStoreV2;
    const threadId = ThreadId.make("thread:toggle-auto");
    yield* createThread(threadId);
    assert.equal((yield* projections.getThread(threadId)).modelRouting, undefined);

    yield* orchestrator.dispatch({
      type: "thread.model-routing.set",
      commandId: CommandId.make("enter-auto"),
      threadId,
      modelRouting: { mode: "auto", policy: "quality" },
    });
    const auto = yield* projections.getThread(threadId);
    assert.deepEqual(auto.modelRouting, { mode: "auto", policy: "quality" });
    assert.deepEqual(auto.modelSelection, modelSelection);
    assert.deepEqual((yield* projections.getThreadShell(threadId))?.modelRouting, {
      mode: "auto",
      policy: "quality",
    });

    yield* orchestrator.dispatch({
      type: "thread.model-routing.set",
      commandId: CommandId.make("leave-auto"),
      threadId,
      modelRouting: null,
    });
    const manual = yield* projections.getThread(threadId);
    assert.isFalse("modelRouting" in manual);
    assert.deepEqual(manual.modelSelection, modelSelection);
    assert.equal(manual.providerInstanceId, instanceId);
    assert.equal((yield* projections.getThreadShell(threadId))?.modelRouting, undefined);
  }).pipe(Effect.provide(layerTest)),
);

it.effect(
  "run and subagent routing decisions and a blocked Auto run persist through the projection",
  () =>
    Effect.gen(function* () {
      const projections = yield* ProjectionStore.ProjectionStoreV2;
      const threadId = ThreadId.make("thread:routing-records");
      const now = yield* DateTime.now;
      yield* createThread(threadId, { mode: "auto" });
      const runId = RunId.make("run:routed");
      const blockedRunId = RunId.make("run:blocked");
      const run = (id: RunId, ordinal: number) => ({
        id,
        threadId,
        ordinal,
        providerInstanceId: instanceId,
        modelSelection,
        providerThreadId: null,
        userMessageId: MessageId.make(`message:${id}`),
        rootNodeId: null,
        activeAttemptId: null,
        status: "completed" as const,
        requestedAt: now,
        startedAt: now,
        completedAt: now,
        checkpointId: null,
        contextHandoffId: null,
      });
      yield* projections.apply({
        id: EventId.make("run:routed"),
        type: "run.created",
        threadId,
        occurredAt: now,
        payload: { ...run(runId, 1), routing: decision },
      });
      yield* projections.apply({
        id: EventId.make("run:blocked"),
        type: "run.created",
        threadId,
        occurredAt: now,
        payload: { ...run(blockedRunId, 2), status: "failed", routingBlocked: blocked },
      });
      const blockedItemId = TurnItemId.make("item:blocked");
      yield* projections.apply({
        id: EventId.make("item:blocked"),
        type: "turn-item.updated",
        threadId,
        runId: blockedRunId,
        occurredAt: now,
        payload: {
          id: blockedItemId,
          threadId,
          runId: blockedRunId,
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 1,
          status: "failed",
          title: null,
          startedAt: now,
          completedAt: now,
          updatedAt: now,
          type: "error",
          failure: {
            class: "provider_error",
            message: "Auto found no usable model.",
            code: ORCHESTRATION_V2_AUTO_ROUTING_BLOCKED_FAILURE_CODE,
            retryable: false,
          },
        },
      });
      const subagentId = NodeId.make("subagent:routed");
      yield* projections.apply({
        id: EventId.make("subagent:routed"),
        type: "subagent.updated",
        threadId,
        occurredAt: now,
        payload: {
          id: subagentId,
          threadId,
          runId,
          parentNodeId: NodeId.make("node:parent"),
          origin: "app_owned",
          createdBy: "agent",
          driver,
          providerInstanceId: instanceId,
          providerThreadId: null,
          childThreadId: null,
          nativeTaskRef: null,
          prompt: "Review the change",
          title: null,
          model: modelSelection.model,
          modelSelection,
          routing: { ...decision, role: "review", demand: "standard" },
          status: "running",
          result: null,
          startedAt: now,
          completedAt: null,
          updatedAt: now,
        },
      });

      const { runs, subagents, turnItems } = yield* projections.getThreadRecords(threadId, [
        "runs",
        "subagents",
        "turnItems",
      ]);
      const blockedItem = turnItems.find((item) => item.id === blockedItemId);
      assert.equal(
        blockedItem?.type === "error" ? blockedItem.failure.code : null,
        ORCHESTRATION_V2_AUTO_ROUTING_BLOCKED_FAILURE_CODE,
      );
      assert.deepEqual(runs.find((candidate) => candidate.id === runId)?.routing, decision);
      assert.deepEqual(
        runs.find((candidate) => candidate.id === blockedRunId)?.routingBlocked,
        blocked,
      );
      assert.deepEqual(subagents.find((candidate) => candidate.id === subagentId)?.routing, {
        ...decision,
        role: "review",
        demand: "standard",
      });
    }).pipe(Effect.provide(layerTest)),
);

it.effect("thread.model-routing-updated round-trips through the JSON event schema", () =>
  Effect.gen(function* () {
    const projections = yield* ProjectionStore.ProjectionStoreV2;
    const threadId = ThreadId.make("thread:routing-json");
    yield* createThread(threadId, { mode: "auto" });
    const thread = yield* projections.getThread(threadId);
    const event = {
      id: EventId.make("routing-json"),
      type: "thread.model-routing-updated" as const,
      threadId,
      occurredAt: thread.updatedAt,
      payload: thread,
    };
    const json = yield* encodeEventJson(event);
    const decoded = yield* decodeEventJson(JSON.parse(JSON.stringify(json)));
    assert.equal(decoded.type, "thread.model-routing-updated");
    assert.deepEqual(
      decoded.type === "thread.model-routing-updated" ? decoded.payload.modelRouting : null,
      { mode: "auto" },
    );
  }).pipe(Effect.provide(layerTest)),
);
