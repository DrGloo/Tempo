import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it } from "@effect/vitest";
import {
  CommandId,
  MessageId,
  ORCHESTRATION_V2_AUTO_ROUTING_BLOCKED_FAILURE_CODE,
  type ModelRouting,
  type ModelSelection,
  type ModelTier,
  NodeId,
  type OrchestrationV2AppThread,
  type OrchestrationV2Run,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  ThreadId,
} from "@drgloo/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { ClaudeProviderCapabilitiesV2 } from "./Adapters/ClaudeAdapterV2.ts";
import { CodexProviderCapabilitiesV2 } from "./Adapters/CodexAdapterV2.ts";
import * as EffectOutbox from "./EffectOutbox.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ProviderReplayHarness from "./testkit/ProviderReplayHarness.ts";
import type * as ProviderAdapter from "@drgloo/provider-core/server/ProviderAdapter";

const projectId = ProjectId.make("project:auto-threads");
const codex = ProviderInstanceId.make("codex");
const claude = ProviderInstanceId.make("claudeAgent");
const placeholder: ModelSelection = { instanceId: codex, model: "gpt-codex" };
const opus: ModelSelection = { instanceId: claude, model: "opus" };

const adapter = (
  instanceId: ProviderInstanceId,
  capabilities: typeof CodexProviderCapabilitiesV2 | typeof ClaudeProviderCapabilitiesV2,
) =>
  ({
    instanceId,
    driver: ProviderDriverKind.make(instanceId),
    getCapabilities: () => Effect.succeed(capabilities),
    planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
    openSession: () => Effect.die("Auto routing must not open provider sessions in these tests"),
  }) as ProviderAdapter.ProviderAdapterV2["Service"];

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
        adapter(codex, CodexProviderCapabilitiesV2),
        adapter(claude, ClaudeProviderCapabilitiesV2),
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
