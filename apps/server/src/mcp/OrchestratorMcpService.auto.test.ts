import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import {
  EnvironmentId,
  type ModelRouting,
  type ModelTier,
  NodeId,
  type OrchestrationV2ServerCommand,
  type OrchestrationV2ThreadProjection,
  type OrchestratorMcpDelegateTaskInput,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  RunId,
  type RuntimeMode,
  type ServerProvider,
  ThreadId,
} from "@drgloo/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import type * as ProviderAdapter from "@drgloo/provider-core/server/ProviderAdapter";
import {
  OrchestratorAutoTeamFullError,
  OrchestratorDispatchError,
} from "../orchestration-v2/Orchestrator.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ThreadLaunchService from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as RemoteDelegation from "../peer/RemoteDelegation.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ScheduledTaskService from "../scheduledTasks/ScheduledTaskService.ts";
import * as SecretRequests from "../secrets/SecretRequests.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import type { McpInvocationScope } from "./McpInvocationContext.ts";
import * as OrchestratorMcpService from "./OrchestratorMcpService.ts";

const parentThreadId = ThreadId.make("thread:mcp-auto-parent");
const parentRunId = RunId.make("run:mcp-auto-parent");
const parentNodeId = NodeId.make("node:mcp-auto-root");
const projectId = ProjectId.make("project:mcp-auto");
const codex = ProviderInstanceId.make("codex");
const claude = ProviderInstanceId.make("claudeAgent");

const scope: McpInvocationScope = {
  environmentId: EnvironmentId.make("environment:mcp-auto"),
  requestNamespace: "provider-session:mcp-auto",
  thread: {
    threadId: parentThreadId,
    providerSessionId: "provider-session:mcp-auto",
    providerInstanceId: codex,
  },
  client: undefined,
  capabilities: new Set(["orchestration"]),
  issuedAt: 1,
};

const provider = (input: {
  readonly instanceId: ProviderInstanceId;
  readonly driver: string;
  readonly models: ReadonlyArray<{ readonly slug: string; readonly tier?: ModelTier }>;
  readonly runtimeModes?: ReadonlyArray<RuntimeMode>;
}): ServerProvider => ({
  instanceId: input.instanceId,
  driver: ProviderDriverKind.make(input.driver),
  enabled: true,
  installed: true,
  version: "test",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-11-25T00:00:00.000Z",
  models: input.models.map((model) => ({
    slug: model.slug,
    name: model.slug,
    isCustom: false,
    capabilities: null,
    ...(model.tier === undefined ? {} : { tier: model.tier }),
  })),
  ...(input.runtimeModes === undefined ? {} : { supportedRuntimeModes: input.runtimeModes }),
  slashCommands: [],
  skills: [],
});

const codexProvider = provider({
  instanceId: codex,
  driver: "codex",
  models: [
    { slug: "gpt-frontier", tier: "frontier" },
    { slug: "gpt-standard", tier: "standard" },
  ],
});
const claudeProvider = provider({
  instanceId: claude,
  driver: "claudeAgent",
  models: [{ slug: "claude-frontier", tier: "frontier" }],
});

let nextId = 0;
const uniqueId = () => ++nextId;

const task = (status: string, id = `node:task-${status}-${uniqueId()}`) => ({
  id: NodeId.make(id),
  threadId: parentThreadId,
  origin: "app_owned",
  status,
  providerInstanceId: codex,
  driver: "codex",
  model: "gpt-standard",
  modelSelection: { instanceId: codex, model: "gpt-standard" },
  childThreadId: ThreadId.make(`thread:${id}`),
  result: null,
});

const parentProjection = (input: {
  readonly modelRouting?: ModelRouting;
  readonly subagent?: boolean;
  readonly subagents?: ReadonlyArray<unknown>;
  readonly interactionMode?: "default" | "plan";
}): OrchestrationV2ThreadProjection =>
  ({
    thread: {
      id: parentThreadId,
      projectId,
      title: "Auto parent",
      createdBy: "user",
      creationSource: "web",
      modelSelection: { instanceId: codex, model: "gpt-frontier" },
      ...(input.modelRouting === undefined ? {} : { modelRouting: input.modelRouting }),
      runtimeMode: "full-access",
      interactionMode: input.interactionMode ?? "default",
      worktreePath: null,
      lineage: {
        parentThreadId: input.subagent === true ? ThreadId.make("thread:lead") : null,
        relationshipToParent: input.subagent === true ? "subagent" : null,
        rootThreadId: parentThreadId,
      },
    },
    runs: [
      {
        id: parentRunId,
        ordinal: 1,
        status: "running",
        rootNodeId: parentNodeId,
        providerInstanceId: codex,
        modelSelection: { instanceId: codex, model: "gpt-frontier" },
      },
    ],
    contextTransfers: [],
    subagents: input.subagents ?? [],
  }) as unknown as OrchestrationV2ThreadProjection;

const dispatchRefused = new Error("captured");

const run = <A, E>(
  input: {
    readonly projection: OrchestrationV2ThreadProjection;
    readonly providers: ReadonlyArray<ServerProvider>;
    readonly settings?: Parameters<typeof ServerSettings.layerTest>[0];
    readonly dispatched?: Array<OrchestrationV2ServerCommand>;
    readonly accepted?: boolean;
    readonly dispatchError?: (command: OrchestrationV2ServerCommand) => unknown;
    readonly remoteDelegations?: Array<unknown>;
  },
  body: (service: OrchestratorMcpService.OrchestratorMcpService["Service"]) => Effect.Effect<A, E>,
) => {
  const layerDependencies = Layer.mergeAll(
    NodeServices.layer,
    NodeCrypto.layer,
    Layer.mock(ThreadManagementService.ThreadManagementService)({
      hasReceipt: () => Effect.succeed(input.accepted === true),
      getThreadRecords: () => Effect.succeed(input.projection),
      dispatch: (command) =>
        Effect.suspend(() => {
          input.dispatched?.push(command);
          return Effect.fail(
            (input.dispatchError?.(command) ??
              new OrchestratorDispatchError({
                commandId: command.commandId,
                commandType: command.type,
                cause: dispatchRefused,
              })) as never,
          );
        }),
    }),
    ServerSettings.layerTest(input.settings ?? {}),
    Layer.mock(ProviderRegistry.ProviderRegistry)({
      getProviders: Effect.succeed(input.providers),
      refreshInstance: () => Effect.succeed(input.providers),
    }),
    Layer.succeed(
      ProviderAdapterRegistry.ProviderAdapterRegistryV2,
      ProviderAdapterRegistry.ProviderAdapterRegistryV2.of({
        list: () => Effect.succeed(input.providers.map((entry) => entry.instanceId)),
        get: (instanceId) =>
          Effect.succeed({ instanceId } as unknown as ProviderAdapter.ProviderAdapterV2["Service"]),
      }),
    ),
    Layer.mock(ProjectService.ProjectService)({ getById: () => Effect.succeedNone }),
    Layer.mock(SecretRequests.SecretRequests)({}),
    Layer.mock(RemoteDelegation.RemoteDelegation)({
      delegate: (_scope, request) =>
        Effect.suspend(() => {
          input.remoteDelegations?.push(request);
          return Effect.die("remote delegation is not part of these tests");
        }),
    }),
    Layer.mock(ScheduledTaskService.ScheduledTaskService)({}),
    Layer.mock(ThreadLaunchService.ThreadLaunchService)({}),
    Layer.mock(GitVcsDriver.GitVcsDriver)({}),
  );
  return Effect.gen(function* () {
    return yield* body(yield* OrchestratorMcpService.OrchestratorMcpService);
  }).pipe(Effect.provide(OrchestratorMcpService.layer.pipe(Layer.provide(layerDependencies))));
};

const delegate = (
  service: OrchestratorMcpService.OrchestratorMcpService["Service"],
  input: Partial<OrchestratorMcpDelegateTaskInput>,
) =>
  service.delegateTask(scope, {
    task: "Build the API.",
    mode: "async",
    clientRequestId: `auto-${uniqueId()}`,
    ...input,
  });

const delegatedRequest = (dispatched: ReadonlyArray<OrchestrationV2ServerCommand>) => {
  const command = dispatched.find((entry) => entry.type === "delegated_task.request");
  assert.isDefined(command);
  return command as Extract<OrchestrationV2ServerCommand, { type: "delegated_task.request" }>;
};

const auto = { mode: "auto" } as const;

describe("delegate_task with an auto target", () => {
  it.effect("starts the child on the model the router selected and records why", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      yield* run(
        {
          projection: parentProjection({ modelRouting: auto }),
          providers: [codexProvider, claudeProvider],
          dispatched,
        },
        (service) =>
          delegate(service, {
            role: "implementation",
            target: { auto: { demand: "standard" } },
          }).pipe(Effect.flip),
      );
      const request = delegatedRequest(dispatched);
      assert.deepEqual(request.modelSelection, { instanceId: codex, model: "gpt-standard" });
      assert.equal(request.routing?.role, "implementation");
      assert.equal(request.routing?.demand, "standard");
      assert.equal(request.routing?.policy, "balanced");
      assert.include(request.routing?.reasons ?? [], "tier_match");
    }),
  );

  it.effect("refuses an auto target mixed with an explicit model and names the conflict", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      const error = yield* run(
        {
          projection: parentProjection({ modelRouting: auto }),
          providers: [codexProvider],
          dispatched,
        },
        (service) =>
          delegate(service, {
            target: { auto: { demand: "standard" }, model: "gpt-frontier" },
          }).pipe(Effect.flip),
      );
      assert.equal(error.code, "invalid_request");
      assert.include(error.message, "target.auto cannot be combined with target.model");
      assert.lengthOf(dispatched, 0);
    }),
  );

  it.effect("refuses an auto target with options or environmentId before anything starts", () =>
    Effect.gen(function* () {
      for (const extra of [
        { options: [{ id: "effort", value: "high" }] },
        { environmentId: EnvironmentId.make("environment:other") },
      ]) {
        const dispatched: Array<OrchestrationV2ServerCommand> = [];
        const remoteDelegations: Array<unknown> = [];
        const error = yield* run(
          {
            projection: parentProjection({ modelRouting: auto }),
            providers: [codexProvider],
            dispatched,
            remoteDelegations,
          },
          (service) =>
            delegate(service, { target: { auto: { demand: "standard" }, ...extra } }).pipe(
              Effect.flip,
            ),
        );
        const field = Object.keys(extra)[0]!;
        assert.equal(error.code, "invalid_request");
        assert.include(error.message, `target.auto cannot be combined with target.${field}`);
        assert.lengthOf(dispatched, 0);
        assert.lengthOf(remoteDelegations, 0);
      }
    }),
  );

  it.effect("replays an accepted delegation without routing it again", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      const error = yield* run(
        {
          // The team is full now; the retry still reaches its receipt, and a fresh route would
          // have recorded a decision.
          projection: parentProjection({
            modelRouting: auto,
            subagents: [task("running"), task("running"), task("running"), task("running")],
          }),
          providers: [
            provider({
              instanceId: codex,
              driver: "codex",
              models: [
                { slug: "gpt-frontier", tier: "frontier" },
                { slug: "gpt-fast", tier: "fast" },
              ],
            }),
          ],
          dispatched,
          accepted: true,
        },
        (service) => delegate(service, { target: { auto: { demand: "deep" } } }).pipe(Effect.flip),
      );
      assert.equal(error.code, "orchestration_error");
      assert.isUndefined(delegatedRequest(dispatched).routing);
    }),
  );

  it.effect("runs an explicit target on an Auto thread on exactly that model", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      yield* run(
        {
          projection: parentProjection({ modelRouting: auto }),
          providers: [codexProvider, claudeProvider],
          dispatched,
        },
        (service) =>
          delegate(service, {
            target: { providerInstanceId: claude, model: "claude-frontier" },
          }).pipe(Effect.flip),
      );
      const request = delegatedRequest(dispatched);
      assert.deepEqual(request.modelSelection, { instanceId: claude, model: "claude-frontier" });
      assert.isUndefined(request.routing);
    }),
  );

  it.effect("tells a manual thread to name a target and creates no child", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      const error = yield* run(
        { projection: parentProjection({}), providers: [codexProvider], dispatched },
        (service) => delegate(service, { target: { auto: { demand: "light" } } }).pipe(Effect.flip),
      );
      assert.equal(error.code, "target_required");
      assert.include(error.message, "Name a target");
      assert.lengthOf(dispatched, 0);
    }),
  );

  it.effect("refuses an auto target from a delegated child and creates no grandchild", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      const error = yield* run(
        {
          projection: parentProjection({ modelRouting: auto, subagent: true }),
          providers: [codexProvider],
          dispatched,
        },
        (service) =>
          delegate(service, { target: { auto: { demand: "standard" } } }).pipe(Effect.flip),
      );
      assert.equal(error.code, "invalid_request");
      assert.include(error.message, "A delegated task cannot use target.auto");
      assert.lengthOf(dispatched, 0);
    }),
  );

  it.effect("fails with the blockers when no model qualifies, starting nothing", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      const error = yield* run(
        {
          projection: parentProjection({ modelRouting: auto }),
          providers: [
            provider({
              instanceId: codex,
              driver: "codex",
              models: [{ slug: "gpt-fast", tier: "fast" }],
            }),
          ],
          dispatched,
        },
        (service) => delegate(service, { target: { auto: { demand: "deep" } } }).pipe(Effect.flip),
      );
      assert.equal(error.code, "provider_unavailable");
      assert.include(error.message, "No available model is strong enough for this task");
      assert.include(error.message, "codex: Not strong enough for this task");
      assert.lengthOf(dispatched, 0);
    }),
  );

  it.effect("steps an inherited runtime mode down to what the routed provider offers", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      yield* run(
        {
          projection: parentProjection({ modelRouting: auto }),
          providers: [
            provider({
              instanceId: claude,
              driver: "claudeAgent",
              models: [{ slug: "claude-standard", tier: "standard" }],
              runtimeModes: ["approval-required", "auto-accept-edits"],
            }),
          ],
          dispatched,
        },
        (service) =>
          delegate(service, { target: { auto: { demand: "standard" } } }).pipe(Effect.flip),
      );
      const request = delegatedRequest(dispatched);
      assert.equal(request.modelSelection.instanceId, claude);
      assert.equal(request.runtimeMode, "auto-accept-edits");
    }),
  );
});

describe("delegate_task auto target modes", () => {
  const narrowCodex = provider({
    instanceId: codex,
    driver: "codex",
    models: [{ slug: "gpt-standard", tier: "standard" }],
    runtimeModes: ["approval-required", "auto-accept-edits"],
  });
  const fullClaude = provider({
    instanceId: claude,
    driver: "claudeAgent",
    models: [{ slug: "claude-standard", tier: "standard" }],
    runtimeModes: ["approval-required", "auto-accept-edits", "full-access"],
  });

  it.effect("prefers a provider that keeps the parent's runtime mode", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      yield* run(
        {
          projection: parentProjection({ modelRouting: auto }),
          providers: [narrowCodex, fullClaude],
          dispatched,
        },
        (service) =>
          delegate(service, { target: { auto: { demand: "standard" } } }).pipe(Effect.flip),
      );
      const request = delegatedRequest(dispatched);
      assert.equal(request.modelSelection.instanceId, claude);
      assert.equal(request.runtimeMode, "full-access");
    }),
  );

  it.effect("filters candidates without an explicit runtime mode and reports the blocker", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      const error = yield* run(
        {
          projection: parentProjection({ modelRouting: auto }),
          providers: [narrowCodex],
          dispatched,
        },
        (service) =>
          delegate(service, {
            runtimeMode: "full-access",
            target: { auto: { demand: "standard" } },
          }).pipe(Effect.flip),
      );
      assert.equal(error.code, "provider_unavailable");
      assert.include(error.message, "Auto found no model");
      assert.lengthOf(dispatched, 0);
    }),
  );

  it.effect("routes a plan-mode child to a provider that can plan", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      yield* run(
        {
          projection: parentProjection({ modelRouting: auto, interactionMode: "plan" }),
          providers: [
            { ...codexProvider, showInteractionModeToggle: false },
            { ...claudeProvider, showInteractionModeToggle: true },
          ],
          dispatched,
        },
        (service) =>
          delegate(service, { target: { auto: { demand: "standard" } } }).pipe(Effect.flip),
      );
      const request = delegatedRequest(dispatched);
      assert.equal(request.modelSelection.instanceId, claude);
      assert.equal(request.interactionMode, "plan");
    }),
  );
});

describe("independent review", () => {
  it.effect("runs on another provider's model when one qualifies", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      yield* run(
        {
          projection: parentProjection({ modelRouting: auto }),
          providers: [
            provider({
              instanceId: codex,
              driver: "codex",
              models: [{ slug: "gpt-frontier", tier: "frontier" }],
            }),
            claudeProvider,
          ],
          dispatched,
        },
        (service) =>
          delegate(service, { role: "review", target: { auto: { demand: "deep" } } }).pipe(
            Effect.flip,
          ),
      );
      const request = delegatedRequest(dispatched);
      assert.deepEqual(request.modelSelection, { instanceId: claude, model: "claude-frontier" });
      assert.include(request.routing?.reasons ?? [], "review_independence");
    }),
  );

  it.effect("excludes the model of the sibling task named by independentOf", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      const reviewed = { ...task("completed", "node:reviewed"), model: "claude-frontier" };
      yield* run(
        {
          projection: parentProjection({
            modelRouting: auto,
            subagents: [
              {
                ...reviewed,
                providerInstanceId: claude,
                modelSelection: { instanceId: claude, model: "claude-frontier" },
              },
            ],
          }),
          providers: [
            provider({
              instanceId: codex,
              driver: "codex",
              models: [{ slug: "gpt-frontier", tier: "frontier" }],
            }),
            claudeProvider,
          ],
          dispatched,
        },
        (service) =>
          delegate(service, {
            role: "review",
            target: { auto: { demand: "deep", independentOf: NodeId.make("node:reviewed") } },
          }).pipe(Effect.flip),
      );
      assert.deepEqual(delegatedRequest(dispatched).modelSelection, {
        instanceId: codex,
        model: "gpt-frontier",
      });
    }),
  );

  it.effect("falls back to the author's model, saying no independent model was available", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      yield* run(
        {
          projection: parentProjection({ modelRouting: auto }),
          providers: [
            provider({
              instanceId: codex,
              driver: "codex",
              models: [{ slug: "gpt-frontier", tier: "frontier" }],
            }),
          ],
          dispatched,
        },
        (service) =>
          delegate(service, { role: "review", target: { auto: { demand: "deep" } } }).pipe(
            Effect.flip,
          ),
      );
      const request = delegatedRequest(dispatched);
      assert.deepEqual(request.modelSelection, { instanceId: codex, model: "gpt-frontier" });
      assert.include(request.routing?.reasons ?? [], "no_independent_model");
    }),
  );
});

describe("Auto team cap", () => {
  it.effect("reports a full team as concurrency_limit with guidance to wait for a completion", () =>
    Effect.gen(function* () {
      const error = yield* run(
        {
          projection: parentProjection({ modelRouting: auto }),
          providers: [codexProvider],
          dispatchError: (command) =>
            new OrchestratorAutoTeamFullError({
              commandId: command.commandId,
              threadId: parentThreadId,
              running: 4,
            }),
        },
        (service) =>
          delegate(service, { target: { auto: { demand: "standard" } } }).pipe(Effect.flip),
      );
      assert.equal(error.code, "concurrency_limit");
      assert.include(error.message, "completion wakes this thread");
    }),
  );

  it.effect("refuses a full team before starting a task in a linked environment", () =>
    Effect.gen(function* () {
      const remoteDelegations: Array<unknown> = [];
      const remote = {
        target: {
          environmentId: EnvironmentId.make("environment:other"),
          model: "gpt-standard",
        },
      };
      const capped = yield* run(
        {
          projection: parentProjection({ modelRouting: auto, subagents: [task("running")] }),
          providers: [codexProvider],
          settings: { autoMode: { maxConcurrentAgents: 1 } },
          remoteDelegations,
        },
        (service) => delegate(service, remote).pipe(Effect.flip),
      );
      assert.equal(capped.code, "concurrency_limit");
      assert.lengthOf(remoteDelegations, 0);
      // A held (idle) or finished task holds no slot, and manual threads have no cap.
      for (const projection of [
        parentProjection({ modelRouting: auto, subagents: [task("idle"), task("completed")] }),
        parentProjection({ subagents: [task("running"), task("running")] }),
      ]) {
        yield* run(
          {
            projection,
            providers: [codexProvider],
            settings: { autoMode: { maxConcurrentAgents: 1 } },
            remoteDelegations,
          },
          (service) => delegate(service, remote).pipe(Effect.exit),
        );
      }
      assert.lengthOf(remoteDelegations, 2);
    }),
  );
});

describe("orchestrator_capabilities on an Auto thread", () => {
  it.effect("reports the policy, cap, running count and usable tiers beside the providers", () =>
    Effect.gen(function* () {
      const result = yield* run(
        {
          projection: parentProjection({
            modelRouting: { mode: "auto", policy: "quality" },
            subagents: [task("running"), task("completed")],
          }),
          providers: [codexProvider, claudeProvider],
        },
        (service) => service.capabilities(scope),
      );
      assert.deepEqual(result.auto, {
        policy: "quality",
        maxConcurrentAgents: 4,
        runningCount: 1,
        availableTiers: ["frontier", "standard"],
      });
      assert.lengthOf(result.providers, 2);
    }),
  );

  it.effect("has no Auto block on a manual thread", () =>
    Effect.gen(function* () {
      const result = yield* run(
        { projection: parentProjection({}), providers: [codexProvider] },
        (service) => service.capabilities(scope),
      );
      assert.isUndefined(result.auto);
    }),
  );
});
