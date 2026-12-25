import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it } from "@effect/vitest";
import { type ModelRouting, type ModelTier } from "@drgloo/contracts/autoRouting";
import {
  CommandId,
  EnvironmentId,
  EventId,
  MessageId,
  NodeId,
  ProjectId,
  RunAttemptId,
  RunId,
  ThreadId,
} from "@drgloo/contracts/baseSchemas";
import { type ModelSelection } from "@drgloo/contracts/modelSelection";
import {
  ORCHESTRATION_V2_AUTO_ROUTING_BLOCKED_FAILURE_CODE,
  type OrchestrationV2AppThread,
  type OrchestrationV2Run,
} from "@drgloo/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type ServerProvider } from "@drgloo/contracts/server";
import { DEFAULT_SERVER_SETTINGS } from "@drgloo/contracts/settings";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { ClaudeProviderCapabilities } from "./Adapters/ClaudeAdapter.ts";
import { CodexProviderCapabilities } from "./Adapters/CodexAdapterSupport.ts";
import { autoOwnerEvidence } from "./autoDelegation.ts";
import * as EffectOutbox from "./EffectOutbox.ts";
import * as EventSink from "./EventSink.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import type * as ProviderAdapter from "@drgloo/provider-core/server/ProviderAdapter";

const projectId = ProjectId.make("project:auto-threads");
const codex = ProviderInstanceId.make("codex");
const claude = ProviderInstanceId.make("claudeAgent");
const placeholder: ModelSelection = { instanceId: codex, model: "gpt-codex" };
const opus: ModelSelection = { instanceId: claude, model: "opus" };

const adapter = (
  instanceId: ProviderInstanceId,
  capabilities: typeof CodexProviderCapabilities | typeof ClaudeProviderCapabilities,
) =>
  ({
    instanceId,
    driver: ProviderDriverKind.make(instanceId),
    getCapabilities: () => Effect.succeed(capabilities),
    planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
    openSession: () => Effect.die("Auto routing must not open provider sessions in these tests"),
  }) as ProviderAdapter.ProviderAdapter["Service"];

function provider(
  instanceId: ProviderInstanceId,
  models: ReadonlyArray<{ readonly slug: string; readonly tier?: ModelTier }>,
  extra: Partial<ServerProvider> = {},
): ServerProvider {
  return {
    instanceId,
    driver: ProviderDriverKind.make(instanceId),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-11-25T00:00:00.000Z",
    models: models.map((model) => ({
      slug: model.slug,
      name: model.slug,
      isCustom: false,
      capabilities: null,
      ...(model.tier === undefined ? {} : { tier: model.tier }),
    })),
    slashCommands: [],
    skills: [],
    ...extra,
  } as ServerProvider;
}

const codexStandard = provider(codex, [{ slug: "gpt-codex", tier: "standard" }]);
const codexFrontier = provider(codex, [{ slug: "gpt-codex", tier: "frontier" }]);
const claudeFrontier = provider(claude, [{ slug: "opus", tier: "frontier" }]);

let providers: ReadonlyArray<ServerProvider> = [];

const layerFor = (
  serverSettings?: Parameters<typeof ProviderReplayHarness.layerWithRegistry>[2],
) => {
  const layerDatabase = SqlitePersistence.layerMemory;
  return Layer.mergeAll(
    layerDatabase,
    ProjectionStore.layer.pipe(Layer.provide(layerDatabase), Layer.provide(NodeCrypto.layerDigest)),
    EffectOutbox.layer.pipe(Layer.provide(layerDatabase)),
    ProviderReplayHarness.layerWithRegistry(
      { name: "auto-thread-routing" },
      ProviderAdapterRegistry.layerFromAdapters([
        adapter(codex, CodexProviderCapabilities),
        adapter(claude, ClaudeProviderCapabilities),
      ]),
      {
        databaseLayer: layerDatabase,
        runEffectWorker: false,
        providers: Effect.sync(() => providers),
        ...serverSettings,
      },
    ),
  );
};
const layerTest = layerFor();

const createThread = (threadId: ThreadId, modelRouting?: ModelRouting) =>
  Effect.gen(function* () {
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    yield* orchestrator.dispatch({
      type: "thread.create",
      commandId: CommandId.make(`create:${threadId}`),
      threadId,
      projectId,
      title: "Auto",
      modelSelection: placeholder,
      ...(modelRouting === undefined ? {} : { modelRouting }),
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      createdBy: "user",
      creationSource: "web",
    });
  });

const send = (
  threadId: ThreadId,
  name: string,
  extra: {
    readonly modelSelection?: ModelSelection;
    readonly modelRouting?: ModelRouting | null;
  } = {},
) =>
  Effect.gen(function* () {
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const commandId = CommandId.make(`send:${threadId}:${name}`);
    yield* orchestrator.dispatch({
      type: "message.dispatch",
      commandId,
      threadId,
      messageId: MessageId.make(`message:${threadId}:${name}`),
      text: `Message ${name}`,
      attachments: [],
      dispatchMode: { type: "start_immediately" },
      createdBy: "user",
      creationSource: "web",
      ...extra,
    });
    return commandId;
  });

const records = (threadId: ThreadId) =>
  ProjectionStore.ProjectionStoreV2.pipe(
    Effect.flatMap((projections) =>
      projections.getThreadRecords(threadId, ["runs", "providerThreads", "turnItems"]),
    ),
  );

const runFor = (threadId: ThreadId, name: string) =>
  records(threadId).pipe(
    Effect.map(({ runs }) =>
      runs.find((run) => run.userMessageId === MessageId.make(`message:${threadId}:${name}`)),
    ),
  );

it.effect("the first message on an Auto thread runs on the routed model and records why", () =>
  Effect.gen(function* () {
    providers = [codexStandard, claudeFrontier];
    const threadId = ThreadId.make("thread:auto-first");
    yield* createThread(threadId, { mode: "auto" });
    const commandId = yield* send(threadId, "first", { modelSelection: placeholder });

    const run = yield* runFor(threadId, "first");
    assert.deepEqual(run?.modelSelection, opus);
    assert.equal(run?.providerInstanceId, claude);
    assert.equal(run?.routing?.role, "lead");
    assert.equal(run?.routing?.plan?.ownership, "initial");
    assert.equal(run?.routing?.plan?.cache, "unknown");
    assert.equal(run?.routing?.policy, "balanced");
    assert.equal(run?.routing?.demand, "deep");
    assert.include(run?.routing?.reasons ?? [], "tier_match");
    const { thread, providerThreads } = yield* records(threadId);
    assert.deepEqual(thread.modelSelection, opus);
    assert.equal(thread.providerInstanceId, claude);
    assert.deepEqual(thread.modelRouting, { mode: "auto" });
    assert.deepEqual(
      providerThreads.map((providerThread) => providerThread.providerInstanceId),
      [claude],
    );
    const nativeThreadRef = {
      driver: ProviderDriverKind.make("claude"),
      nativeId: "root",
      strength: "strong",
    } as const;
    const owner = { ...providerThreads[0]!, nativeThreadRef };
    const turn = {
      nodeId: run!.rootNodeId!,
      providerThreadId: owner.id,
      status: "completed",
      nativeThreadRef,
      model: opus.model,
      tokenUsage: { usedTokens: 22, inputTokens: 20, updatedAt: "2026-09-03T12:00:00Z" },
    } as const;
    assert.deepEqual(autoOwnerEvidence(run, owner, turn).usage, turn.tokenUsage);
    const compacted = autoOwnerEvidence(run, owner, turn, true);
    assert.isUndefined(compacted.usage);
    assert.equal(compacted.incumbent?.model, opus.model);
    assert.deepEqual(autoOwnerEvidence(run, { ...owner, providerInstanceId: codex }, turn), {});
    const { model: _model, ...unreported } = turn;
    assert.isUndefined(autoOwnerEvidence(run, owner, unreported).usage);
    for (const change of [
      { model: "substituted" },
      { nodeId: NodeId.make("child") },
      { promptDropped: true as const },
      { nativeThreadRef: { ...nativeThreadRef, nativeId: "replaced" } },
    ]) {
      assert.deepEqual(autoOwnerEvidence(run, owner, { ...turn, ...change }), {});
    }
    const effects = yield* (yield* EffectOutbox.EffectOutboxV2).listByCommandId(commandId);
    assert.isTrue(effects.some((effect) => effect.request.type === "provider-turn.start"));
  }).pipe(Effect.provide(layerTest)),
);

it.effect("a blocked Auto dispatch keeps the message, explains why and contacts no provider", () =>
  Effect.gen(function* () {
    providers = [
      provider(codex, [{ slug: "gpt-codex", tier: "frontier" }], {
        auth: { status: "unauthenticated" },
      }),
      provider(claude, [{ slug: "opus", tier: "frontier" }], { status: "error" }),
    ];
    const threadId = ThreadId.make("thread:auto-blocked");
    yield* createThread(threadId, { mode: "auto" });
    const commandId = yield* send(threadId, "blocked");

    const run = yield* runFor(threadId, "blocked");
    assert.equal(run?.status, "failed");
    assert.isNotNull(run?.completedAt);
    assert.isNull(run?.providerThreadId);
    assert.isUndefined(run?.routing);
    assert.equal(run?.routingBlocked?.status, "blocked");
    assert.deepEqual(
      run?.routingBlocked?.filtered.map((entry) => [entry.providerInstanceId, entry.reason]),
      [
        [codex, "unauthenticated"],
        [claude, "error"],
      ],
    );
    const { thread, providerThreads, turnItems } = yield* records(threadId);
    assert.deepEqual(providerThreads, []);
    assert.deepEqual(thread.modelSelection, placeholder);
    const error = turnItems.find((item) => item.type === "error" && item.runId === run?.id);
    assert.equal(
      error?.type === "error" ? error.failure.code : null,
      ORCHESTRATION_V2_AUTO_ROUTING_BLOCKED_FAILURE_CODE,
    );
    assert.isTrue(
      turnItems.some((item) => item.type === "user_message" && item.text === "Message blocked"),
    );
    assert.deepEqual(yield* (yield* EffectOutbox.EffectOutboxV2).listByCommandId(commandId), []);

    // Once a provider connects, the next message routes as a first dispatch.
    providers = [codexFrontier];
    yield* send(threadId, "after-connect");
    const routed = yield* runFor(threadId, "after-connect");
    assert.deepEqual(routed?.modelSelection, placeholder);
    assert.equal(routed?.routing?.role, "lead");
  }).pipe(Effect.provide(layerTest)),
);

it.effect("a send during active work keeps its model", () =>
  Effect.gen(function* () {
    providers = [codexStandard, claudeFrontier];
    const threadId = ThreadId.make("thread:auto-second");
    yield* createThread(threadId, { mode: "auto" });
    yield* send(threadId, "first");
    // The first run is still active.
    providers = [codexFrontier, provider(claude, [{ slug: "opus", tier: "standard" }])];
    yield* send(threadId, "second");

    const second = yield* runFor(threadId, "second");
    assert.deepEqual(second?.modelSelection, opus);
    assert.isUndefined(second?.routing);
    assert.deepEqual((yield* records(threadId)).thread.modelSelection, opus);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("a queued Auto turn routes a new task independently of the active turn", () =>
  Effect.gen(function* () {
    providers = [codexStandard, claudeFrontier];
    const threadId = ThreadId.make("thread:auto-queue");
    yield* createThread(threadId, { mode: "auto" });
    yield* send(threadId, "first");
    yield* (yield* Orchestrator.OrchestratorV2).dispatch({
      type: "message.dispatch",
      commandId: CommandId.make("auto-queue"),
      threadId,
      messageId: MessageId.make("message:" + threadId + ":queued"),
      text: "Fix a typo",
      attachments: [],
      dispatchMode: { type: "queue_after_active" },
      createdBy: "user",
      creationSource: "web",
    });
    const queued = yield* runFor(threadId, "queued");
    assert.equal(queued?.routing?.demand, "light");
    assert.deepEqual(queued?.modelSelection, placeholder);
    assert.deepEqual((yield* records(threadId)).thread.modelSelection, opus);

    // A restart holds the queue. The selected provider disappears before manual resume.
    const before = yield* records(threadId);
    const now = yield* DateTime.now;
    yield* (yield* EventSink.EventSinkV2).write({
      events: before.runs.map((run) => ({
        id: EventId.make("recovery:" + run.id),
        type: "run.updated" as const,
        threadId,
        runId: run.id,
        occurredAt: now,
        payload:
          run.status === "queued"
            ? { ...run, queueHeld: true }
            : { ...run, status: "cancelled" as const, completedAt: now },
      })),
    });
    providers = [claudeFrontier];
    const start = {
      type: "queued-run.start" as const,
      commandId: CommandId.make("start-auto-held"),
      threadId,
      runId: queued!.id,
    };
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    yield* orchestrator.dispatch(start);
    const failed = yield* runFor(threadId, "queued");
    assert.equal(failed?.status, "failed");
    assert.deepEqual(failed?.modelSelection, placeholder);
    providers = [codexStandard, claudeFrontier];
    yield* orchestrator.dispatch(start);
    assert.deepEqual(yield* runFor(threadId, "queued"), failed);
    assert.lengthOf((yield* records(threadId)).runs, 2);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("leaving Auto keeps the routed model for the next turn", () =>
  Effect.gen(function* () {
    providers = [codexStandard, claudeFrontier];
    const threadId = ThreadId.make("thread:auto-leave");
    yield* createThread(threadId, { mode: "auto" });
    yield* send(threadId, "first");
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    yield* orchestrator.dispatch({
      type: "thread.model-routing.set",
      commandId: CommandId.make("leave-auto"),
      threadId,
      modelRouting: null,
    });
    yield* send(threadId, "manual");

    const manual = yield* runFor(threadId, "manual");
    const { thread } = yield* records(threadId);
    assert.isUndefined(thread.modelRouting);
    assert.deepEqual(thread.modelSelection, opus);
    assert.deepEqual(manual?.modelSelection, opus);
    assert.isUndefined(manual?.routing);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("entering Auto while a manual run is active keeps its current model", () =>
  Effect.gen(function* () {
    providers = [codexStandard, claudeFrontier];
    const threadId = ThreadId.make("thread:auto-reenter");
    yield* createThread(threadId);
    yield* send(threadId, "manual");
    yield* send(threadId, "auto", { modelRouting: { mode: "auto" } });

    const auto = yield* runFor(threadId, "auto");
    const { thread } = yield* records(threadId);
    assert.deepEqual(thread.modelRouting, { mode: "auto" });
    assert.deepEqual(thread.modelSelection, placeholder);
    assert.deepEqual(auto?.modelSelection, placeholder);
    assert.isUndefined(auto?.routing);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("a manual thread keeps its selection even when Auto would pick another model", () =>
  Effect.gen(function* () {
    providers = [codexStandard, claudeFrontier];
    const threadId = ThreadId.make("thread:manual");
    yield* createThread(threadId);
    yield* send(threadId, "manual", { modelSelection: placeholder });

    const run = yield* runFor(threadId, "manual");
    const { thread } = yield* records(threadId);
    assert.isUndefined(thread.modelRouting);
    assert.deepEqual(run?.modelSelection, placeholder);
    assert.isUndefined(run?.routing);
    assert.isUndefined(run?.routingBlocked);
  }).pipe(
    Effect.provide(
      layerFor({
        serverSettings: {
          fallbackModelSelection: opus,
          defaultModelSelection: placeholder,
        },
      }),
    ),
  ),
);

it.effect("Auto chooses only among providers that are already connected", () =>
  Effect.gen(function* () {
    // The registry mock implements only getProviders, so any refresh or sign-in attempt dies.
    providers = [
      codexFrontier,
      provider(claude, [{ slug: "opus", tier: "frontier" }], {
        auth: { status: "unauthenticated" },
      }),
      provider(ProviderInstanceId.make("opencode"), [{ slug: "big", tier: "frontier" }], {
        enabled: false,
        status: "disabled",
      }),
    ];
    const threadId = ThreadId.make("thread:auto-connected");
    yield* createThread(threadId, { mode: "auto" });
    yield* send(threadId, "first");

    const run = yield* runFor(threadId, "first");
    assert.deepEqual(run?.modelSelection, placeholder);
    assert.equal(run?.routing?.filteredCount, 2);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("an Auto thread routes under its project's policy override", () =>
  Effect.gen(function* () {
    providers = [codexStandard, claudeFrontier];
    const threadId = ThreadId.make("thread:auto-project-policy");
    yield* createThread(threadId);
    yield* send(threadId, "first", { modelRouting: { mode: "auto" } });

    const run = yield* runFor(threadId, "first");
    assert.equal(run?.routing?.policy, "speed");
    assert.equal(run?.routing?.demand, "standard");
    assert.deepEqual(run?.modelSelection, placeholder);
    assert.deepEqual((yield* records(threadId)).thread.modelRouting, { mode: "auto" });
  }).pipe(
    Effect.provide(
      layerFor({
        serverSettings: { projectSettingsOverrides: { [projectId]: { autoModePolicy: "speed" } } },
      }),
    ),
  ),
);

const setSelection = (
  threadId: ThreadId,
  name: string,
  modelSelection: ModelSelection,
  type: "thread.model-selection.set" | "provider.switch" = "thread.model-selection.set",
) =>
  Orchestrator.OrchestratorV2.pipe(
    Effect.flatMap((orchestrator) =>
      orchestrator.dispatch({
        type,
        commandId: CommandId.make(`select:${threadId}:${name}`),
        threadId,
        modelSelection,
      }),
    ),
  );

const highEffort = [{ id: "effort", value: "high" }] as const;

it.effect("the routed lead takes the routed model's defaults, not the preview's options", () =>
  Effect.gen(function* () {
    providers = [codexStandard, claudeFrontier];
    const threadId = ThreadId.make("thread:auto-default-options");
    yield* createThread(threadId, { mode: "auto" });
    yield* send(threadId, "first", { modelSelection: { ...opus, options: highEffort } });

    assert.deepEqual((yield* runFor(threadId, "first"))?.modelSelection, opus);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("a blocked route re-checks providers awaiting a check once and routes to them", () => {
  const refreshed: Array<ProviderInstanceId> = [];
  const opencode = ProviderInstanceId.make("opencode");
  return Effect.gen(function* () {
    // Codex has not finished its first probe; OpenCode is turned off and is never re-checked.
    providers = [
      provider(codex, [{ slug: "gpt-codex", tier: "frontier" }], {
        installed: false,
        status: "warning",
        auth: { status: "unknown" },
      }),
      provider(opencode, [{ slug: "big", tier: "frontier" }], {
        enabled: false,
        status: "disabled",
      }),
    ];
    const threadId = ThreadId.make("thread:auto-recheck");
    yield* createThread(threadId, { mode: "auto" });
    yield* send(threadId, "first");

    const run = yield* runFor(threadId, "first");
    assert.deepEqual(refreshed, [codex]);
    assert.isUndefined(run?.routingBlocked);
    assert.deepEqual(run?.modelSelection, placeholder);
    assert.equal(run?.routing?.role, "lead");
  }).pipe(
    Effect.provide(
      layerFor({
        refreshProviderInstance: (instanceId) =>
          Effect.sync(() => {
            refreshed.push(instanceId);
            providers = [codexFrontier, ...providers.filter((entry) => entry.instanceId !== codex)];
            return providers;
          }),
      }),
    ),
  );
});

it.effect(
  "a route still blocked after the re-check is recorded once and never auto-resumes",
  () => {
    const refreshed: Array<ProviderInstanceId> = [];
    return Effect.gen(function* () {
      providers = [
        provider(codex, [{ slug: "gpt-codex", tier: "frontier" }], {
          auth: { status: "unauthenticated" },
        }),
      ];
      const threadId = ThreadId.make("thread:auto-still-blocked");
      yield* createThread(threadId, { mode: "auto" });
      yield* send(threadId, "first");

      const run = yield* runFor(threadId, "first");
      assert.deepEqual(refreshed, [codex]);
      assert.equal(run?.status, "failed");
      assert.equal(run?.routingBlocked?.filtered[0]?.reason, "unauthenticated");
      const { thread } = yield* records(threadId);
      assert.isNotOk(thread.limitRecovery);
      assert.deepEqual(thread.modelRouting, { mode: "auto" });
    }).pipe(
      Effect.provide(
        layerFor({
          refreshProviderInstance: (instanceId) =>
            Effect.sync(() => {
              refreshed.push(instanceId);
              return providers;
            }),
        }),
      ),
    );
  },
);

it.effect("a send that names another model on a routed Auto thread leaves Auto for it", () =>
  Effect.gen(function* () {
    providers = [codexStandard, claudeFrontier];
    const threadId = ThreadId.make("thread:auto-send-pick");
    yield* createThread(threadId, { mode: "auto" });
    yield* send(threadId, "first", { modelSelection: placeholder });
    // A selection that keeps the model may still change its options and stays in Auto.
    yield* send(threadId, "effort", { modelSelection: { ...opus, options: highEffort } });
    assert.deepEqual((yield* runFor(threadId, "effort"))?.modelSelection, {
      ...opus,
      options: highEffort,
    });
    assert.deepEqual((yield* records(threadId)).thread.modelRouting, { mode: "auto" });

    // Clients defer a cross-provider pick to the next send and never send `modelRouting: null`.
    yield* send(threadId, "pick", { modelSelection: placeholder });
    const pick = yield* runFor(threadId, "pick");
    assert.deepEqual(pick?.modelSelection, placeholder);
    assert.isUndefined((yield* records(threadId)).thread.modelRouting);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("picking a model leaves Auto, while changing only its options stays in Auto", () =>
  Effect.gen(function* () {
    providers = [codexStandard, claudeFrontier];
    const threadId = ThreadId.make("thread:auto-picker");
    yield* createThread(threadId, { mode: "auto" });
    yield* send(threadId, "first");

    yield* setSelection(threadId, "effort", { ...opus, options: highEffort });
    let { thread } = yield* records(threadId);
    assert.deepEqual(thread.modelRouting, { mode: "auto" });
    assert.deepEqual(thread.modelSelection, { ...opus, options: highEffort });
    yield* send(threadId, "effort");
    assert.deepEqual((yield* runFor(threadId, "effort"))?.modelSelection, {
      ...opus,
      options: highEffort,
    });

    yield* setSelection(threadId, "model", { instanceId: claude, model: "sonnet" });
    ({ thread } = yield* records(threadId));
    assert.isUndefined(thread.modelRouting);
    assert.deepEqual(thread.modelSelection, { instanceId: claude, model: "sonnet" });
  }).pipe(Effect.provide(layerTest)),
);

it.effect("switching provider leaves Auto", () =>
  Effect.gen(function* () {
    providers = [codexStandard, claudeFrontier];
    const threadId = ThreadId.make("thread:auto-provider-switch");
    yield* createThread(threadId, { mode: "auto" });
    yield* setSelection(threadId, "switch", opus, "provider.switch");

    const { thread } = yield* records(threadId);
    assert.isUndefined(thread.modelRouting);
    assert.deepEqual(thread.modelSelection, opus);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("a side chat of an Auto thread that never ran routes its first message", () =>
  Effect.gen(function* () {
    providers = [
      provider(codex, [{ slug: "gpt-codex", tier: "frontier" }], {
        auth: { status: "unauthenticated" },
      }),
    ];
    const sourceId = ThreadId.make("thread:auto-fork-source");
    yield* createThread(sourceId, { mode: "auto" });
    yield* send(sourceId, "blocked");
    const forkId = ThreadId.make("thread:auto-fork");
    yield* (yield* Orchestrator.OrchestratorV2).dispatch({
      type: "thread.fork",
      commandId: CommandId.make("fork:auto-fork"),
      sourceThreadId: sourceId,
      targetThreadId: forkId,
      sourcePoint: { type: "latest_stable" },
      sideChat: true,
      createdBy: "user",
      creationSource: "web",
    });

    providers = [codexStandard, claudeFrontier];
    yield* send(forkId, "first", { modelSelection: placeholder });
    const run = yield* runFor(forkId, "first");
    assert.deepEqual(run?.modelSelection, opus);
    assert.equal(run?.routing?.role, "lead");
  }).pipe(Effect.provide(layerTest)),
);

it.effect("a side chat of a routed Auto thread leaves Auto for a model picked before it runs", () =>
  Effect.gen(function* () {
    providers = [codexStandard, claudeFrontier];
    const sourceId = ThreadId.make("thread:auto-routed-source");
    yield* createThread(sourceId, { mode: "auto" });
    yield* send(sourceId, "first", { modelSelection: placeholder });
    const forkId = ThreadId.make("thread:auto-routed-fork");
    yield* (yield* Orchestrator.OrchestratorV2).dispatch({
      type: "thread.fork",
      commandId: CommandId.make("fork:auto-routed-fork"),
      sourceThreadId: sourceId,
      targetThreadId: forkId,
      sourcePoint: { type: "latest_stable" },
      sideChat: true,
      createdBy: "user",
      creationSource: "web",
    });

    yield* send(forkId, "pick", { modelSelection: placeholder });
    assert.deepEqual((yield* runFor(forkId, "pick"))?.modelSelection, placeholder);
    assert.isUndefined((yield* records(forkId)).thread.modelRouting);
  }).pipe(Effect.provide(layerTest)),
);

it("routes only a lead that has not run, or a fork of a source that never ran", () => {
  const thread = {
    modelRouting: { mode: "auto" },
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: "thread:lead" },
    forkedFrom: null,
  } as unknown as OrchestrationV2AppThread;
  const projection = { thread, providerThreads: [], runs: [] };
  const lineage = (relationshipToParent: "fork" | "subagent") => ({
    ...projection,
    thread: {
      ...thread,
      lineage: {
        ...thread.lineage,
        parentThreadId: ThreadId.make("thread:lead"),
        relationshipToParent,
      },
    },
  });
  const blockedRun = { routingBlocked: { status: "blocked" } } as unknown as OrchestrationV2Run;
  const routedRun = { routing: { role: "lead" } } as unknown as OrchestrationV2Run;

  assert.isTrue(Orchestrator.awaitsAutoLeadRouting(projection));
  assert.isTrue(Orchestrator.awaitsAutoLeadRouting({ ...projection, runs: [blockedRun] }));
  assert.isFalse(Orchestrator.awaitsAutoLeadRouting({ ...projection, runs: [routedRun] }));
  assert.isFalse(Orchestrator.awaitsAutoLeadRouting(lineage("fork")));
  assert.isTrue(
    Orchestrator.awaitsAutoLeadRouting(lineage("fork"), {
      providerThreads: [],
      runs: [blockedRun],
    }),
  );
  assert.isFalse(
    Orchestrator.awaitsAutoLeadRouting(lineage("fork"), { providerThreads: [], runs: [routedRun] }),
  );
  assert.isFalse(
    Orchestrator.awaitsAutoLeadRouting(lineage("subagent"), { providerThreads: [], runs: [] }),
  );
  assert.isFalse(Orchestrator.awaitsAutoLeadRouting(lineage("subagent")));
  assert.isFalse(
    Orchestrator.awaitsAutoLeadRouting({
      ...projection,
      thread: { ...thread, forkedFrom: { type: "node", nodeId: NodeId.make("node:parent") } },
    }),
  );
  const { modelRouting: _manual, ...manual } = thread;
  assert.isFalse(Orchestrator.awaitsAutoLeadRouting({ ...projection, thread: manual }));
});

it.effect("a managed Auto review admits each slot once under the lead's lock", () =>
  Effect.gen(function* () {
    providers = [
      provider(claude, [
        { slug: "sonnet", tier: "standard" },
        { slug: "judge", tier: "standard" },
        { slug: "opus", tier: "frontier" },
        { slug: "critic", tier: "frontier" },
      ]),
    ];
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const threadId = ThreadId.make("thread:auto-managed-review");
    yield* createThread(threadId, { mode: "auto" });
    yield* orchestrator.dispatch({
      type: "message.dispatch",
      commandId: CommandId.make("send:managed-review"),
      threadId,
      messageId: MessageId.make("message:managed-review"),
      text: "Implement a sidebar",
      attachments: [],
      dispatchMode: { type: "start_immediately" },
      createdBy: "user",
      creationSource: "web",
    });
    const current = yield* records(threadId);
    const lead = current.runs[0]!;
    assert.equal(lead.routing?.workflow, "cascade");
    assert.deepEqual(
      lead.routing?.review?.slots.map((slot) => [slot.id, slot.state]),
      [
        ["judge", "planned"],
        ["repair", "planned"],
      ],
    );
    let ordinal = 0;
    const decide = (
      command:
        | { readonly type: "run.auto-review.reserve"; readonly draftDigest: string }
        | {
            readonly type: "run.auto-review.settle";
            readonly verdict: "rejected" | "proposed";
          },
      slot: "judge" | "repair",
      requestDigest: string,
    ) =>
      orchestrator
        .dispatch(
          command.type === "run.auto-review.reserve"
            ? {
                type: command.type,
                commandId: CommandId.make(`review:${(ordinal += 1)}`),
                threadId,
                runId: lead.id,
                slot,
                requestDigest,
                draftDigest: command.draftDigest,
                materialBytes: 64,
                callerAttemptId:
                  requestDigest === "stale" ? RunAttemptId.make("previous") : lead.activeAttemptId!,
              }
            : {
                type: command.type,
                commandId: CommandId.make(`review:${(ordinal += 1)}`),
                threadId,
                runId: lead.id,
                slot,
                requestDigest,
                outcome: { type: "result", verdict: command.verdict, findings: 1 },
              },
        )
        .pipe(
          Effect.as("accepted"),
          Effect.catch((error) => Effect.succeed(String("cause" in error ? error.cause : error))),
        );
    const review = () =>
      records(threadId).pipe(Effect.map(({ runs }) => runs[0]!.routing!.review!));
    const reserve = { type: "run.auto-review.reserve", draftDigest: "draft" } as const;

    assert.include(yield* decide(reserve, "judge", "stale"), "auto_review:run_not_active");
    // A repair before a rejection is refused without a charge.
    assert.include(
      yield* decide(reserve, "repair", "repair-early"),
      "auto_review:repair_not_permitted",
    );
    assert.equal((yield* review()).starts, 0);
    const duplicates = yield* Effect.all(
      [decide(reserve, "judge", "judge-1"), decide(reserve, "judge", "judge-1")],
      { concurrency: 2 },
    );
    assert.deepEqual(duplicates.toSorted(), ["accepted", "auto_review:slot_settled"]);
    assert.include(yield* decide(reserve, "judge", "judge-2"), "auto_review:conflicting_request");
    assert.equal((yield* review()).starts, 1);
    const { settings } = yield* ProviderReplayHarness.ReplayControls;
    yield* settings.updateSettings({ autoMode: { managedReview: false } });
    yield* decide({ type: "run.auto-review.settle", verdict: "rejected" }, "judge", "judge-1");
    assert.include(yield* decide(reserve, "repair", "disabled"), "auto_review:slot_unavailable");
    assert.equal((yield* review()).starts, 1);
    yield* settings.updateSettings({ autoMode: { managedReview: true } });
    // A second settlement, a late duplicate, changes nothing.
    yield* decide({ type: "run.auto-review.settle", verdict: "proposed" }, "judge", "judge-1");
    assert.deepEqual(
      (yield* review()).slots.map((slot) => [slot.id, slot.state, slot.verdict]),
      [
        ["judge", "completed", "rejected"],
        ["repair", "planned", undefined],
      ],
    );
    assert.include(
      yield* decide({ ...reserve, draftDigest: "other" }, "repair", "repair-1"),
      "auto_review:draft_mismatch",
    );
    yield* decide(reserve, "repair", "repair-1");
    const spent = yield* review();
    assert.equal(spent.starts, 2);
    assert.equal(spent.slots[1]?.state, "running");
    const stopped = yield* DateTime.now;
    const active = (yield* records(threadId)).runs[0]!;
    yield* (yield* EventSink.EventSinkV2).write({
      events: [
        {
          id: EventId.make("cancel:managed-review"),
          type: "run.updated",
          threadId,
          runId: active.id,
          occurredAt: stopped,
          payload: { ...active, status: "cancelled", completedAt: stopped },
        },
      ],
    });
    yield* decide({ type: "run.auto-review.settle", verdict: "proposed" }, "repair", "repair-1");
    const final = yield* review();
    assert.equal(final.starts, 2);
    assert.equal(final.slots[1]?.state, "cancelled");
    assert.isUndefined(final.slots[1]?.verdict);

    const parallel = ThreadId.make("thread:parallel");
    yield* createThread(parallel, { mode: "auto" });
    yield* send(parallel, "Investigate the race condition");
    const author = (yield* records(parallel)).runs[0]!;
    assert.equal(author.routing?.workflow, "critique");
    yield* Effect.forEach(
      ["correctness", "regression"] as const,
      (slot) =>
        orchestrator.dispatch({
          type: "run.auto-review.reserve",
          commandId: CommandId.make("reserve:" + slot),
          threadId: parallel,
          runId: author.id,
          callerAttemptId: author.activeAttemptId!,
          slot,
          requestDigest: slot,
          draftDigest: "same-revision",
          materialBytes: 64,
        }),
      { concurrency: 2 },
    );
    const critics = (yield* records(parallel)).runs[0]!.routing!.review!;
    assert.equal(critics.starts, 2);
    assert.deepEqual(
      critics.slots.map((slot) => slot.state),
      ["running", "running"],
    );
  }).pipe(
    Effect.provide(
      layerFor({
        providerInstances: {
          listInstances: Effect.succeed([
            {
              instanceId: claude,
              textGeneration: { generateAutoReview: () => Effect.die("unused") },
            } as never,
          ]),
        },
        serverSettings: {
          autoMode: { ...DEFAULT_SERVER_SETTINGS.autoMode, managedReview: true },
        },
      }),
    ),
  ),
);

it.effect.each(["wake", "stopped", "disposed"] as const)(
  "managed review slots follow a yielded turn through %s",
  (outcome) =>
    Effect.gen(function* () {
      providers = [
        provider(claude, [
          { slug: "sonnet", tier: "standard" },
          { slug: "judge", tier: "standard" },
          { slug: "opus", tier: "frontier" },
        ]),
      ];
      const orchestrator = yield* Orchestrator.OrchestratorV2;
      const sink = yield* EventSink.EventSinkV2;
      const threadId = ThreadId.make("thread:auto-review-turn");
      yield* createThread(threadId, { mode: "auto" });
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make("send:auto-review-turn"),
        threadId,
        messageId: MessageId.make("message:auto-review-turn"),
        text: "Implement a sidebar",
        attachments: [],
        dispatchMode: { type: "start_immediately" },
        createdBy: "user",
        creationSource: "web",
      });
      const lead = (yield* records(threadId)).runs[0]!;
      assert.equal(lead.routing?.review?.slots[1]?.state, "planned");
      let ordinal = 0;
      const decide = (
        command:
          | {
              readonly type: "run.auto-review.reserve";
              readonly draftDigest: string;
              readonly attempt: RunAttemptId;
            }
          | { readonly type: "run.auto-review.settle"; readonly verdict: "rejected" | "proposed" },
        runId: OrchestrationV2Run["id"],
        slot: "judge" | "repair",
        requestDigest: string,
      ) =>
        orchestrator
          .dispatch(
            command.type === "run.auto-review.reserve"
              ? {
                  type: command.type,
                  commandId: CommandId.make(`turn-review:${(ordinal += 1)}`),
                  threadId,
                  runId,
                  slot,
                  requestDigest,
                  draftDigest: command.draftDigest,
                  materialBytes: 64,
                  callerAttemptId: command.attempt,
                }
              : {
                  type: command.type,
                  commandId: CommandId.make(`turn-review:${(ordinal += 1)}`),
                  threadId,
                  runId,
                  slot,
                  requestDigest,
                  outcome: { type: "result", verdict: command.verdict, findings: 1 },
                },
          )
          .pipe(
            Effect.as("accepted"),
            Effect.catch((error) => Effect.succeed(String("cause" in error ? error.cause : error))),
          );
      const plan = () =>
        records(threadId).pipe(
          Effect.map(({ runs }) => runs.find((run) => run.id === lead.id)!.routing!.review!),
        );
      const write = (name: string, events: ReadonlyArray<Record<string, unknown>>) =>
        sink.write({
          events: events.map((event, index) => ({
            id: EventId.make(`turn-review:${name}:${index}`),
            threadId,
            ...event,
          })) as never,
        });

      const judge = {
        type: "run.auto-review.reserve",
        draftDigest: "draft",
        attempt: lead.activeAttemptId!,
      } as const;
      assert.equal(yield* decide(judge, lead.id, "judge", "judge-1"), "accepted");
      // A lifecycle writer holding the run from before the review cannot refund or reopen it.
      const now = yield* DateTime.now;
      yield* write("stale", [
        { type: "run.updated", runId: lead.id, occurredAt: now, payload: lead },
      ]);
      assert.deepEqual(
        (yield* plan()).slots.map((slot) => [slot.id, slot.state]),
        [
          ["judge", "running"],
          ["repair", "planned"],
        ],
      );
      assert.equal((yield* plan()).starts, 1);

      // The lead yields on an ordinary delegation: its remaining slot stays open for the completion.
      const taskId = NodeId.make("node:turn-review-task");
      const task = {
        id: taskId,
        threadId,
        runId: lead.id,
        parentNodeId: lead.rootNodeId,
        origin: "app_owned" as const,
        createdBy: "agent" as const,
        driver: ProviderDriverKind.make(claude),
        providerInstanceId: claude,
        providerThreadId: null,
        childThreadId: null,
        nativeTaskRef: null,
        prompt: "Collect the failing cases.",
        title: null,
        model: null,
        completionWake: "settled_only" as const,
        status: "running" as const,
        result: null,
        startedAt: now,
        completedAt: null,
        updatedAt: now,
      };
      yield* write("yield", [
        {
          type: "subagent.updated",
          runId: lead.id,
          nodeId: taskId,
          driver: task.driver,
          providerInstanceId: claude,
          occurredAt: now,
          payload: task,
        },
        {
          type: "run.updated",
          runId: lead.id,
          providerInstanceId: lead.providerInstanceId,
          occurredAt: now,
          payload: { ...lead, status: "completed", activeAttemptId: null, completedAt: now },
        },
      ]);
      assert.equal((yield* plan()).slots[1]?.state, "planned");

      // The task's completion resumes the lead in a new run of the same logical turn.
      const wakeMessageId = MessageId.make("message:turn-review-wake");
      const wakeRunId = RunId.make("run:turn-review-wake");
      const wakeAttempt = RunAttemptId.make("attempt:turn-review-wake");
      const yielded = (yield* records(threadId)).runs.find((run) => run.id === lead.id)!;
      if (outcome !== "wake") {
        yield* write("close", [
          {
            type: "run.updated",
            runId: lead.id,
            occurredAt: now,
            payload: {
              ...yielded,
              delegatedCompletion: { disposition: outcome, nextGeneration: 1, delivery: null },
            },
          },
        ]);
        assert.equal((yield* plan()).slots[0]?.state, "cancelled");
        assert.equal((yield* plan()).slots[1]?.state, "skipped");
        assert.equal((yield* plan()).starts, 1);
        return;
      }
      yield* decide(
        { type: "run.auto-review.settle", verdict: "rejected" },
        lead.id,
        "judge",
        "judge-1",
      );

      assert.equal((yield* plan()).slots[0]?.verdict, "rejected");
      const wakeRun: OrchestrationV2Run = {
        ...lead,
        id: wakeRunId,
        ordinal: 2,
        routing: undefined,
        userMessageId: wakeMessageId,
        rootNodeId: NodeId.make("node:wake-root"),
        activeAttemptId: wakeAttempt,
        status: "running",
        startedAt: now,
        completedAt: null,
        workStartedAt: now,
      };
      const { routing: _routing, ...wakeRunPayload } = wakeRun;
      yield* write("wake", [
        {
          type: "run.updated",
          runId: lead.id,
          providerInstanceId: lead.providerInstanceId,
          occurredAt: now,
          payload: {
            ...yielded,
            delegatedCompletion: { disposition: "open", nextGeneration: 2, delivery: null },
          },
        },
        {
          type: "subagent.updated",
          runId: lead.id,
          nodeId: taskId,
          driver: task.driver,
          providerInstanceId: claude,
          occurredAt: now,
          payload: {
            ...task,
            status: "completed",
            result: "done",
            completedAt: now,
            completionDelivery: { state: "delivered", observedByRunId: null },
          },
        },
        {
          type: "message.updated",
          runId: wakeRunId,
          occurredAt: now,
          payload: {
            id: wakeMessageId,
            threadId,
            runId: wakeRunId,
            nodeId: null,
            role: "user",
            text: "Background task finished",
            attachments: [],
            streaming: false,
            createdBy: "agent",
            creationSource: "server",
            createdAt: now,
            updatedAt: now,
            delegatedCompletion: { parentRunId: lead.id, generation: 1, taskIds: [taskId] },
          },
        },
        {
          type: "run.updated",
          runId: wakeRunId,
          providerInstanceId: lead.providerInstanceId,
          occurredAt: now,
          payload: wakeRunPayload,
        },
      ]);
      const repair = { ...judge, attempt: wakeAttempt } as const;
      assert.include(
        yield* decide(
          { ...repair, attempt: lead.activeAttemptId! },
          wakeRunId,
          "repair",
          "repair-1",
        ),
        "auto_review:run_not_active",
      );
      assert.include(
        yield* decide({ ...repair, draftDigest: "other" }, wakeRunId, "repair", "repair-1"),
        "auto_review:draft_mismatch",
      );
      assert.equal(yield* decide(repair, wakeRunId, "repair", "repair-1"), "accepted");
      const spent = yield* plan();
      assert.equal(spent.starts, 2);
      assert.equal(spent.slots[1]?.state, "running");
      yield* (yield* ProviderReplayHarness.ReplayControls).settings.updateSettings({
        autoMode: { maxConcurrentAgents: 1 },
      });
      const blocked = yield* orchestrator
        .dispatch({
          type: "delegated_task.remote.request",
          commandId: CommandId.make("wake:ordinary"),
          parentThreadId: threadId,
          parentRunId: wakeRunId,
          parentNodeId: wakeRun.rootNodeId!,
          task: "Collect more examples",
          driver: ProviderDriverKind.make("remote"),
          modelSelection: placeholder,
          remoteChild: {
            environmentId: EnvironmentId.make("environment:other"),
            threadId: ThreadId.make("thread:other"),
            label: "Other",
          },
          completionWake: "always",
        })
        .pipe(Effect.flip);
      assert.equal(blocked._tag, "OrchestratorAutoTeamFullError");
      assert.include(
        yield* decide(judge, lead.id, "judge", "judge-2"),
        "auto_review:run_not_active",
      );

      // The completion run ends the logical turn: the unfinished repair closes and stays charged.
      const ended = yield* DateTime.now;
      yield* write("end", [
        {
          type: "run.updated",
          runId: wakeRunId,
          providerInstanceId: lead.providerInstanceId,
          occurredAt: ended,
          payload: {
            ...wakeRunPayload,
            status: "completed",
            activeAttemptId: null,
            completedAt: ended,
          },
        },
      ]);
      assert.equal((yield* plan()).slots[1]?.state, "cancelled");
      yield* decide(
        { type: "run.auto-review.settle", verdict: "proposed" },
        wakeRunId,
        "repair",
        "repair-1",
      );
      const final = yield* plan();
      assert.equal(final.starts, 2);
      assert.deepEqual(
        final.slots.map((slot) => [slot.id, slot.state, slot.verdict]),
        [
          ["judge", "completed", "rejected"],
          ["repair", "cancelled", undefined],
        ],
      );
    }).pipe(
      Effect.provide(
        layerFor({
          providerInstances: {
            listInstances: Effect.succeed([
              {
                instanceId: claude,
                textGeneration: { generateAutoReview: () => Effect.die("unused") },
              } as never,
            ]),
          },
          serverSettings: {
            autoMode: { ...DEFAULT_SERVER_SETTINGS.autoMode, managedReview: true },
          },
        }),
      ),
    ),
);
