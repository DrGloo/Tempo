import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { type ModelTier } from "@drgloo/contracts/autoRouting";
import {
  CommandId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ThreadId,
} from "@drgloo/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type ServerProvider } from "@drgloo/contracts/server";
import { checkpointWorkspace } from "@drgloo/provider-testing/replayWorkspace";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { ClaudeProviderCapabilities } from "../orchestration-v2/Adapters/ClaudeAdapter.ts";
import { CodexProviderCapabilities } from "../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as CommandReceiptStore from "../orchestration-v2/CommandReceiptStore.ts";
import * as LegacyV1ThreadImporter from "../orchestration-v2/legacy/LegacyV1ThreadImporter.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import * as ThreadLaunchService from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as RemoteDelegation from "../peer/RemoteDelegation.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistryMock from "../provider/testUtils/providerRegistryMock.ts";
import * as ScheduledTaskService from "../scheduledTasks/ScheduledTaskService.ts";
import * as SecretRequests from "../secrets/SecretRequests.ts";
import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import type { McpInvocationScope } from "./McpInvocationContext.ts";
import * as OrchestratorMcpService from "./OrchestratorMcpService.ts";
import type * as ProviderAdapter from "@drgloo/provider-core/server/ProviderAdapter";

const projectId = ProjectId.make("project:create-threads-auto");
const parentThreadId = ThreadId.make("thread:create-threads-auto-parent");
const codex = ProviderInstanceId.make("codex");
const claude = ProviderInstanceId.make("claudeAgent");

const scope: McpInvocationScope = {
  environmentId: EnvironmentId.make("environment:create-threads-auto"),
  requestNamespace: "provider-session:create-threads-auto",
  thread: {
    threadId: parentThreadId,
    providerSessionId: "provider-session:create-threads-auto",
    providerInstanceId: codex,
  },
  client: undefined,
  capabilities: new Set(["orchestration"]),
  issuedAt: 1,
};

const snapshot = (
  instanceId: ProviderInstanceId,
  slug: string,
  tier: ModelTier,
): ServerProvider => ({
  instanceId,
  driver: ProviderDriverKind.make(instanceId),
  enabled: true,
  installed: true,
  version: "test",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-11-25T00:00:00.000Z",
  models: [{ slug, name: slug, isCustom: false, capabilities: null, tier }],
  slashCommands: [],
  skills: [],
});
const providers = [snapshot(codex, "gpt-5.4", "standard"), snapshot(claude, "opus", "frontier")];
// What Auto routes from; target checks keep reading `providers`.
let routedFrom: ReadonlyArray<ServerProvider> = providers;

const adapter = (
  instanceId: ProviderInstanceId,
  capabilities: typeof CodexProviderCapabilities | typeof ClaudeProviderCapabilities,
) =>
  ({
    instanceId,
    driver: ProviderDriverKind.make(instanceId),
    getCapabilities: () => Effect.succeed(capabilities),
    planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
    openSession: () => Effect.die("Thread creation is checked before provider execution."),
  }) as ProviderAdapter.ProviderAdapter["Service"];

const layerTest = Layer.unwrap(
  Effect.gen(function* () {
    const cwd = yield* checkpointWorkspace("mcp-create-threads-auto");
    const layerRegistry = ProviderAdapterRegistry.layerFromAdapters([
      adapter(codex, CodexProviderCapabilities),
      adapter(claude, ClaudeProviderCapabilities),
    ]);
    const layerDatabase = SqlitePersistence.layerMemory;
    const layerOrchestrator = ProviderReplayHarness.layerWithRegistry(
      { name: "mcp-create-threads-auto", runtimePolicyOverride: { cwd } },
      layerRegistry,
      {
        databaseLayer: layerDatabase,
        runEffectWorker: false,
        providers: Effect.sync(() => routedFrom),
      },
    );
    const layerSettings = ServerSettings.layerTest();
    const layerThreads = ThreadManagementService.layer.pipe(
      Layer.provideMerge(layerOrchestrator),
      Layer.provide(
        LegacyV1ThreadImporter.layer.pipe(
          Layer.provide(layerOrchestrator),
          Layer.provide(layerDatabase),
        ),
      ),
      Layer.provide(CommandReceiptStore.layer.pipe(Layer.provide(layerDatabase))),
      Layer.provideMerge(layerSettings),
    );
    return OrchestratorMcpService.layer.pipe(
      Layer.provide(Layer.mock(ThreadLaunchService.ThreadLaunchService)({})),
      Layer.provide(Layer.mock(GitVcsDriver.GitVcsDriver)({})),
      Layer.provideMerge(layerThreads),
      Layer.provide(
        Layer.mergeAll(
          NodeServices.layer,
          NodeCrypto.layer,
          ServerConfig.layerTest(cwd, cwd).pipe(Layer.provide(NodeServices.layer)),
          layerRegistry,
          layerDatabase,
          layerSettings,
          ProviderRegistryMock.layer(providers),
          Layer.mock(ProjectService.ProjectService)({ getById: () => Effect.succeedNone }),
          Layer.mock(SecretRequests.SecretRequests)({}),
          Layer.mock(RemoteDelegation.RemoteDelegation)({}),
          Layer.mock(ScheduledTaskService.ScheduledTaskService)({}),
        ),
      ),
    );
  }),
);

it.effect("create_threads starts an Auto thread on the model the router picks", () =>
  Effect.gen(function* () {
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const service = yield* OrchestratorMcpService.OrchestratorMcpService;
    yield* orchestrator.dispatch({
      type: "thread.create",
      createdBy: "user",
      creationSource: "web",
      commandId: CommandId.make("parent:create"),
      threadId: parentThreadId,
      projectId,
      title: "MCP parent",
      modelSelection: { instanceId: codex, model: "gpt-5.4" },
      runtimeMode: "approval-required",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
    });
    yield* orchestrator.dispatch({
      type: "message.dispatch",
      createdBy: "user",
      creationSource: "web",
      commandId: CommandId.make("parent:start"),
      threadId: parentThreadId,
      messageId: MessageId.make("parent:message"),
      text: "Create a thread.",
      attachments: [],
      dispatchMode: { type: "start_immediately" },
    });

    const mixed = yield* service
      .createThreads(scope, {
        threads: [
          { prompt: "Plan it.", modelRouting: { mode: "auto" } },
          { prompt: "Fix it.", modelRouting: { mode: "auto" }, target: { model: "gpt-5.4" } },
        ],
      })
      .pipe(Effect.flip);
    assert.equal(mixed.code, "invalid_request");
    assert.include(mixed.message, "Thread 2");

    const created = yield* service.createThreads(scope, {
      threads: [{ prompt: "Plan the migration.", modelRouting: { mode: "auto" } }],
      clientRequestId: "auto-thread",
    });
    const child = created.threads[0]!;
    assert.equal(child.providerInstanceId, claude);
    assert.equal(child.model, "opus");
    const projection = yield* orchestrator.getThreadProjection(child.threadId);
    assert.deepEqual(projection.thread.modelRouting, { mode: "auto" });
    assert.equal(projection.runs[0]?.routing?.role, "lead");
    assert.deepEqual(projection.runs[0]?.modelSelection, { instanceId: claude, model: "opus" });

    // A retry reports the committed thread even when the router would now pick another model.
    routedFrom = [providers[0]!];
    const retried = yield* service.createThreads(scope, {
      threads: [{ prompt: "Plan the migration.", modelRouting: { mode: "auto" } }],
      clientRequestId: "auto-thread",
    });
    routedFrom = providers;
    assert.equal(retried.threads[0]?.threadId, child.threadId);
    assert.equal(retried.threads[0]?.providerInstanceId, claude);
    assert.equal(retried.threads[0]?.model, "opus");
    assert.lengthOf((yield* orchestrator.getThreadProjection(child.threadId)).runs, 1);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("create_threads takes Auto with the parent's model and reports a blocked route", () =>
  Effect.gen(function* () {
    routedFrom = providers;
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const service = yield* OrchestratorMcpService.OrchestratorMcpService;
    const leadThreadId = ThreadId.make("thread:create-threads-auto-lead");
    const leadScope: McpInvocationScope = {
      ...scope,
      requestNamespace: "provider-session:create-threads-auto-lead",
      thread: {
        threadId: leadThreadId,
        providerSessionId: "provider-session:create-threads-auto-lead",
        providerInstanceId: claude,
      },
    };
    yield* orchestrator.dispatch({
      type: "thread.create",
      createdBy: "user",
      creationSource: "web",
      commandId: CommandId.make("lead:create"),
      threadId: leadThreadId,
      projectId,
      title: "Auto lead",
      modelSelection: { instanceId: codex, model: "gpt-5.4" },
      modelRouting: { mode: "auto" },
      runtimeMode: "approval-required",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
    });
    yield* orchestrator.dispatch({
      type: "message.dispatch",
      createdBy: "user",
      creationSource: "web",
      commandId: CommandId.make("lead:start"),
      threadId: leadThreadId,
      messageId: MessageId.make("lead:message"),
      text: "Split the work.",
      attachments: [],
      dispatchMode: { type: "start_immediately" },
    });

    const autoTarget = yield* service
      .createThreads(leadScope, {
        threads: [{ prompt: "Plan it.", target: { auto: {} } as never }],
      })
      .pipe(Effect.flip);
    assert.equal(autoTarget.code, "invalid_request");
    assert.include(autoTarget.message, "modelRouting");

    const inherited = yield* service.createThreads(leadScope, {
      threads: [{ prompt: "Plan it." }, { prompt: "Name it.", target: { model: "opus" } }],
      clientRequestId: "inherit",
    });
    const [follows, named] = inherited.threads;
    assert.deepEqual(
      (yield* orchestrator.getThreadProjection(follows!.threadId)).thread.modelRouting,
      { mode: "auto" },
    );
    assert.isUndefined(
      (yield* orchestrator.getThreadProjection(named!.threadId)).thread.modelRouting,
    );

    routedFrom = providers.map((entry) => ({ ...entry, auth: { status: "unauthenticated" } }));
    const blocked = yield* service.createThreads(leadScope, {
      threads: [{ prompt: "Try it.", modelRouting: { mode: "auto" } }],
      clientRequestId: "blocked",
    });
    assert.equal(blocked.threads[0]?.status, "failed");
    assert.deepEqual(
      blocked.threads[0]?.routingBlocked?.filtered.map((entry) => entry.reason),
      ["unauthenticated", "unauthenticated"],
    );
  }).pipe(Effect.provide(layerTest)),
);

it.effect("create_threads refuses Auto from a thread a linked environment delegated", () =>
  Effect.gen(function* () {
    routedFrom = providers;
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const service = yield* OrchestratorMcpService.OrchestratorMcpService;
    const delegatedThreadId = ThreadId.make("thread:create-threads-auto-delegated");
    const delegatedScope: McpInvocationScope = {
      ...scope,
      requestNamespace: "provider-session:create-threads-auto-delegated",
      thread: {
        threadId: delegatedThreadId,
        providerSessionId: "provider-session:create-threads-auto-delegated",
        providerInstanceId: codex,
      },
    };
    yield* orchestrator.dispatch({
      type: "thread.create",
      createdBy: "agent",
      creationSource: "mcp",
      commandId: CommandId.make("delegated:create"),
      threadId: delegatedThreadId,
      projectId,
      title: "Delegated here",
      modelSelection: { instanceId: codex, model: "gpt-5.4" },
      runtimeMode: "approval-required",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      linkOrigin: { sessionId: "mcp-session:linked", label: "Linked laptop" },
      delegatedFrom: {
        environmentId: EnvironmentId.make("environment:linked"),
        threadId: ThreadId.make("thread:linked-lead"),
        title: "Linked lead",
      },
    });
    yield* orchestrator.dispatch({
      type: "message.dispatch",
      createdBy: "agent",
      creationSource: "mcp",
      commandId: CommandId.make("delegated:start"),
      threadId: delegatedThreadId,
      messageId: MessageId.make("delegated:message"),
      text: "Do the task.",
      attachments: [],
      dispatchMode: { type: "start_immediately" },
    });

    const refused = yield* service
      .createThreads(delegatedScope, {
        threads: [{ prompt: "Plan it.", modelRouting: { mode: "auto" } }],
      })
      .pipe(Effect.flip);
    assert.equal(refused.code, "invalid_request");
    assert.include(refused.message, "cannot create threads in Auto");
  }).pipe(Effect.provide(layerTest)),
);
