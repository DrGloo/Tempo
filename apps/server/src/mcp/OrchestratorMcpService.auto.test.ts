import { McpProviderSessions } from "@drgloo/provider-core/server/McpProviderSessions";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import {
  type ModelRouting,
  type ModelTier,
  type AutoReviewPlan,
} from "@drgloo/contracts/autoRouting";
import {
  EnvironmentId,
  MessageId,
  NodeId,
  ProjectId,
  RunAttemptId,
  RunId,
  ThreadId,
} from "@drgloo/contracts/baseSchemas";
import { TextGenerationError } from "@drgloo/contracts/git";
import {
  type OrchestrationV2ServerCommand,
  type OrchestrationV2ThreadProjection,
} from "@drgloo/contracts/orchestrationV2";
import { type OrchestratorMcpDelegateTaskInput } from "@drgloo/contracts/orchestratorMcp";
import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { type ServerProvider } from "@drgloo/contracts/server";
import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import {
  AUTO_REVIEW_MATERIAL_MAX_BYTES,
  planAutoReview,
  reserveAutoReview,
  settleAutoReview,
} from "@drgloo/shared/autoReview";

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
import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import { autoReviewMaterial } from "./autoReviewRequest.ts";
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
        activeAttemptId: RunAttemptId.make("attempt:mcp-auto"),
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
    readonly waitForThread?: ThreadManagementService.ThreadManagementService["Service"]["waitForThread"];
    readonly dispatch?: ThreadManagementService.ThreadManagementService["Service"]["dispatch"];
    readonly textGeneration?: Partial<TextGeneration.TextGeneration["Service"]>;
    /** A projection the test's dispatch changes; read on every load. */
    readonly state?: { projection: OrchestrationV2ThreadProjection };
  },
  body: (service: OrchestratorMcpService.OrchestratorMcpService["Service"]) => Effect.Effect<A, E>,
) => {
  const layerDependencies = Layer.mergeAll(
    NodeServices.layer,
    ServerConfig.layerTest(process.cwd(), { prefix: "tempo-mcp-auto-" }).pipe(
      Layer.provide(NodeServices.layer),
    ),
    Layer.mock(McpProviderSessions)({
      read: () => Effect.succeed({ providerSessionId: scope.thread!.providerSessionId } as never),
    }),
    NodeCrypto.layer,
    SqlitePersistence.layerMemory,
    Layer.mock(ThreadManagementService.ThreadManagementService)({
      waitForThread: input.waitForThread ?? (() => Effect.never),
      hasReceipt: () => Effect.succeed(input.accepted === true),
      getThreadRecords: () => Effect.sync(() => input.state?.projection ?? input.projection),
      isProviderInstanceEnabledForProject: () => Effect.succeed(true),
      dispatch:
        input.dispatch ??
        ((command) =>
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
          })),
    }),
    input.textGeneration === undefined
      ? Layer.empty
      : Layer.mock(TextGeneration.TextGeneration)(input.textGeneration),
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
          Effect.succeed({ instanceId } as unknown as ProviderAdapter.ProviderAdapter["Service"]),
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

  it.effect("refuses an auto target mixed with a model, options or environmentId", () =>
    Effect.gen(function* () {
      for (const extra of [
        { model: "gpt-frontier" },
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

describe("auto_review", () => {
  const reviewer = { providerInstanceId: claude, model: "claude-frontier" };
  const withPlan = (review: AutoReviewPlan | undefined) => {
    const projection = parentProjection({ modelRouting: auto });
    const lead = projection.runs[0]!;
    return {
      ...projection,
      runs: [
        {
          ...lead,
          routing: {
            policy: "balanced",
            role: "lead",
            demand: "standard",
            reasons: [],
            consideredCount: 1,
            filteredCount: 0,
            workflow: "cascade",
            ...(review === undefined ? {} : { review }),
          },
        },
      ],
    } as OrchestrationV2ThreadProjection;
  };
  const request = { slot: "judge" as const, question: "Is the fix right?", draft: "diff --git a" };

  /** Applies the decider's pure rules to the projection, as the orchestrator does under its lock. */
  const decider = (state: { projection: OrchestrationV2ThreadProjection }) =>
    ((command: OrchestrationV2ServerCommand) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const lead = state.projection.runs[0]!;
        const review = lead.routing!.review!;
        let next = review;
        if (command.type === "run.auto-review.reserve") {
          const reserved = reserveAutoReview(review, {
            ...command,
            now,
            otherRunning: 0,
            maxConcurrent: 4,
          });
          if (reserved.type === "refused") {
            return yield* Effect.fail(
              new OrchestratorDispatchError({
                commandId: command.commandId,
                commandType: command.type,
                cause: `auto_review:${reserved.reason}`,
              }) as never,
            );
          }
          if (reserved.type === "reserved") next = reserved.plan;
        } else if (command.type === "run.auto-review.settle") {
          next = settleAutoReview(review, { ...command, now, runActive: true }).plan;
        }
        state.projection = {
          ...state.projection,
          runs: state.projection.runs.map((candidate, index) =>
            index === 0 ? { ...lead, routing: { ...lead.routing!, review: next } } : candidate,
          ),
        } as OrchestrationV2ThreadProjection;
        return {} as never;
      })) satisfies ThreadManagementService.ThreadManagementService["Service"]["dispatch"];

  it.effect("fails closed without an isolated review route, starting nothing", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      const failure = yield* run(
        {
          projection: withPlan(
            planAutoReview({ workflow: "cascade", judge: reviewer, repair: undefined }),
          ),
          providers: [codexProvider, claudeProvider],
          dispatched,
        },
        (service) => service.autoReview(scope, request).pipe(Effect.flip),
      );
      assert.equal(failure.code, "provider_unavailable");
      assert.deepEqual(dispatched, []);
    }),
  );

  it.effect("preserves the review budget if the judge becomes scarce after planning", () =>
    Effect.gen(function* () {
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      const failure = yield* run(
        {
          projection: withPlan(
            planAutoReview({ workflow: "cascade", judge: reviewer, repair: undefined }),
          ),
          providers: [
            codexProvider,
            {
              ...claudeProvider,
              usageLimits: {
                checkedAt: claudeProvider.checkedAt,
                windows: [{ id: "five_hour", kind: "session", label: "Session", usedPercent: 99 }],
              },
            },
          ],
          dispatched,
          textGeneration: { generateAutoReview: () => Effect.die("no review may start") },
        },
        (service) => service.autoReview(scope, request).pipe(Effect.flip),
      );
      assert.equal(failure.code, "provider_unavailable");
      assert.deepEqual(dispatched, []);
    }),
  );

  it.effect("refuses a turn without a plan and oversized Unicode material before charging", () =>
    Effect.gen(function* () {
      const generate = () => Effect.die("no review may start");
      const noPlan = yield* run(
        {
          projection: withPlan(undefined),
          providers: [codexProvider, claudeProvider],
          textGeneration: { generateAutoReview: generate },
        },
        (service) => service.autoReview(scope, request).pipe(Effect.flip),
      );
      assert.equal(noPlan.code, "invalid_request");
      assert.include(noPlan.message, "no managed review slot");
      const oversized = yield* run(
        {
          projection: withPlan(
            planAutoReview({ workflow: "cascade", judge: reviewer, repair: undefined }),
          ),
          providers: [codexProvider, claudeProvider],
          textGeneration: { generateAutoReview: generate },
        },
        (service) =>
          service
            .autoReview(scope, {
              ...request,
              draft: "é".repeat(AUTO_REVIEW_MATERIAL_MAX_BYTES / 2),
            })
            .pipe(Effect.flip),
      );
      assert.equal(oversized.code, "invalid_request");
      assert.include(oversized.message, "16 KiB");
    }),
  );

  it.effect("runs the reserved reviewer once and returns its validated verdict", () =>
    Effect.gen(function* () {
      const state = {
        projection: withPlan(
          planAutoReview({ workflow: "cascade", judge: reviewer, repair: undefined }),
        ),
      };
      const calls: Array<{ readonly prompt: string; readonly modelSelection: unknown }> = [];
      const { first, again, conflict } = yield* run(
        {
          projection: state.projection,
          state,
          providers: [codexProvider, claudeProvider],
          dispatch: decider(state),
          textGeneration: {
            generateAutoReview: (input) =>
              Effect.sync(() => {
                calls.push(input);
                return {
                  kind: "verdict" as const,
                  score: 2,
                  evidence: "The loop skips the last item.",
                  defects: [{ issue: "Off by one", evidence: "i < length - 1" }],
                };
              }),
          },
        },
        (service) =>
          Effect.gen(function* () {
            const first = yield* service.autoReview(scope, request);
            const again = yield* service.autoReview(scope, request);
            const conflict = yield* service
              .autoReview(scope, { ...request, question: "Something else?" })
              .pipe(Effect.flip);
            return { first, again, conflict };
          }),
      );
      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0]?.modelSelection, {
        instanceId: claude,
        model: "claude-frontier",
      });
      assert.include(calls[0]?.prompt ?? "", "diff --git a");
      assert.deepEqual(
        { status: first.status, verdict: first.verdict, score: first.score },
        { status: "completed", verdict: "rejected", score: 2 },
      );
      assert.deepEqual(first.defects, [{ issue: "Off by one", evidence: "i < length - 1" }]);
      assert.include(first.next, "Rejected");
      // The duplicate replays the slot without the findings or another start.
      assert.equal(again.status, "completed");
      assert.isUndefined(again.defects);
      assert.equal(conflict.code, "invalid_request");
      const review = state.projection.runs[0]?.routing?.review;
      assert.equal(review?.starts, 1);
      assert.deepEqual(
        review?.slots.map((slot) => [slot.id, slot.state, slot.verdict, slot.findings]),
        [
          ["judge", "completed", "rejected", 1],
          ["repair", "unavailable", undefined, undefined],
        ],
      );
    }),
  );

  it.effect("an observer timeout during a yield does not cancel or restart a judge", () =>
    Effect.gen(function* () {
      const state = {
        projection: withPlan(
          planAutoReview({ workflow: "cascade", judge: reviewer, repair: undefined }),
        ),
      };
      const observed = yield* Deferred.make<boolean>();
      const result = yield* run(
        {
          projection: state.projection,
          state,
          providers: [codexProvider, claudeProvider],
          dispatch: decider(state),
          waitForThread: (input) =>
            Deferred.succeed(observed, input.untilDelegatedWorkSettled === true).pipe(
              Effect.as({ threadId: parentThreadId, run: null, timedOut: true }),
            ),
          textGeneration: {
            generateAutoReview: () =>
              Deferred.await(observed).pipe(
                Effect.andThen(Effect.yieldNow),
                Effect.as(verdict(2, [{ issue: "Boundary", evidence: "Off by one" }])),
              ),
          },
        },
        (service) => service.autoReview(scope, request),
      );
      assert.isTrue(yield* Deferred.await(observed));
      assert.equal(result.verdict, "rejected");
      assert.equal(state.projection.runs[0]?.routing?.review?.starts, 1);
    }),
  );

  it.effect.each(["disconnect", "deadline"] as const)(
    "releases capacity on %s without refunding a start",
    (end) =>
      Effect.gen(function* () {
        const state = {
          projection: withPlan(
            planAutoReview({ workflow: "cascade", judge: reviewer, repair: undefined }),
          ),
        };
        const started = yield* Deferred.make<void>();
        yield* run(
          {
            projection: state.projection,
            state,
            providers: [codexProvider, claudeProvider],
            dispatch: decider(state),
            textGeneration: {
              generateAutoReview: () =>
                Deferred.succeed(started, undefined).pipe(Effect.andThen(Effect.never)),
            },
          },
          (service) =>
            Effect.gen(function* () {
              const call = yield* service.autoReview(scope, request).pipe(Effect.forkChild);
              yield* Deferred.await(started);
              if (end === "disconnect") yield* Fiber.interrupt(call);
              else {
                yield* TestClock.adjust("91 seconds");
                yield* Fiber.join(call);
              }
            }),
        );
        const plan = state.projection.runs[0]?.routing?.review;
        assert.equal(plan?.starts, 1);
        assert.equal(plan?.slots[0]?.state, end === "disconnect" ? "failed" : "timed_out");
      }),
  );

  it.effect("records a provider failure without acceptance", () =>
    Effect.gen(function* () {
      const state = {
        projection: withPlan(
          planAutoReview({ workflow: "cascade", judge: reviewer, repair: undefined }),
        ),
      };
      const result = yield* run(
        {
          projection: state.projection,
          state,
          providers: [codexProvider, claudeProvider],
          dispatch: decider(state),
          textGeneration: {
            generateAutoReview: () =>
              Effect.fail(
                new TextGenerationError({ operation: "generateAutoReview", detail: "quota" }),
              ),
          },
        },
        (service) => service.autoReview(scope, request),
      );
      assert.equal(result.status, "failed");
      assert.isUndefined(result.verdict);
      assert.include(result.next, "did not complete");
      assert.equal(state.projection.runs[0]?.routing?.review?.slots[0]?.reason, "provider_error");
    }),
  );
  const verdict = (score: number, defects: ReadonlyArray<{ issue: string; evidence: string }>) => ({
    kind: "verdict" as const,
    score,
    evidence: "Read the loop bounds.",
    defects,
  });

  it.effect("lets a delegated completion run use its logical turn's remaining repair slot", () =>
    Effect.gen(function* () {
      const repairer = { providerInstanceId: claude, model: "claude-frontier" };
      const judgeRef = { providerInstanceId: codex, model: "gpt-standard" };
      const draftDigest = autoReviewMaterial({ ...request, slot: "repair" }).draftDigest;
      const rejected: AutoReviewPlan = {
        ...planAutoReview({ workflow: "cascade", judge: judgeRef, repair: repairer }),
        starts: 1,
      };
      const plan: AutoReviewPlan = {
        ...rejected,
        slots: rejected.slots.map((slot) =>
          slot.id === "judge"
            ? {
                ...slot,
                state: "completed",
                verdict: "rejected",
                requestDigest: "judge",
                draftDigest,
              }
            : slot,
        ),
      };
      const base = withPlan(plan);
      const lead = base.runs[0]!;
      const wakeMessageId = MessageId.make("message:mcp-auto-wake");
      const projection = (disposition: "open" | "stopped") =>
        ({
          ...base,
          runs: [
            {
              ...lead,
              status: "completed",
              activeAttemptId: null,
              delegatedCompletion: { disposition, nextGeneration: 2, delivery: null },
            },
            {
              ...lead,
              id: RunId.make("run:mcp-auto-wake"),
              ordinal: 2,
              routing: undefined,
              userMessageId: wakeMessageId,
              activeAttemptId: RunAttemptId.make("attempt:mcp-auto-wake"),
            },
          ],
          messages: [
            {
              id: wakeMessageId,
              role: "user",
              delegatedCompletion: { parentRunId: parentRunId, generation: 1, taskIds: [] },
            },
          ],
        }) as unknown as OrchestrationV2ThreadProjection;
      const stopped = yield* run(
        {
          projection: projection("stopped"),
          providers: [codexProvider, claudeProvider],
          textGeneration: { generateAutoReview: () => Effect.die("no review may start") },
        },
        (service) => service.autoReview(scope, { ...request, slot: "repair" }).pipe(Effect.flip),
      );
      assert.include(stopped.message, "no managed review slot");

      const state = { projection: projection("open") };
      const calls: Array<string> = [];
      const result = yield* run(
        {
          projection: state.projection,
          state,
          providers: [codexProvider, claudeProvider],
          dispatch: decider(state),
          textGeneration: {
            generateAutoReview: (input) =>
              Effect.sync(() => {
                calls.push(input.kind);
                return { kind: "repair" as const, correction: "i < length", rationale: "Bound." };
              }),
          },
        },
        (service) => service.autoReview(scope, { ...request, slot: "repair" }),
      );
      assert.deepEqual(calls, ["repair"]);
      assert.equal(result.verdict, "proposed");
      assert.include(result.next, "Untrusted proposal");
      const review = state.projection.runs[0]?.routing?.review;
      assert.equal(review?.starts, 2);
      assert.equal(review?.slots[1]?.verdict, "proposed");
    }),
  );

  it.effect("binds both critics to one draft and starts no third helper", () =>
    Effect.gen(function* () {
      const state = {
        projection: withPlan(
          planAutoReview({
            workflow: "critique",
            correctness: reviewer,
            regression: { providerInstanceId: codex, model: "gpt-standard" },
          }),
        ),
      };
      const calls: Array<string> = [];
      const { first, divergent, retry } = yield* run(
        {
          projection: state.projection,
          state,
          providers: [codexProvider, claudeProvider],
          dispatch: decider(state),
          textGeneration: {
            generateAutoReview: (input) =>
              Effect.sync(() => {
                calls.push(input.modelSelection.model);
                return verdict(4, []);
              }),
          },
        },
        (service) =>
          Effect.gen(function* () {
            const correctness = yield* service.autoReview(scope, {
              ...request,
              slot: "correctness",
            });
            const divergent = yield* service
              .autoReview(scope, { ...request, slot: "regression", draft: "diff --git b" })
              .pipe(Effect.flip);
            const regression = yield* service.autoReview(scope, {
              ...request,
              slot: "regression",
              question: "Are the tests enough?",
            });
            const retry = yield* service
              .autoReview(scope, { ...request, slot: "correctness", question: "Again?" })
              .pipe(Effect.flip);
            return { first: [correctness, regression], divergent, retry };
          }),
      );
      // The first critic fixed the draft bytes; the divergent call started nothing.
      assert.include(divergent.message, "identical draft bytes");
      assert.deepEqual(calls.toSorted(), ["claude-frontier", "gpt-standard"]);
      assert.deepEqual(
        first.map((entry) => [entry.status, entry.verdict]),
        [
          ["completed", "accepted"],
          ["completed", "accepted"],
        ],
      );
      assert.include(first[0]!.next, "reviewed draft only");
      assert.equal(retry.code, "invalid_request");
      assert.equal(state.projection.runs[0]?.routing?.review?.starts, 2);
    }),
  );

  it.effect("refuses a reviewer that is the author's model on another account", () =>
    Effect.gen(function* () {
      const second = ProviderInstanceId.make("codex-2");
      const dispatched: Array<OrchestrationV2ServerCommand> = [];
      const failure = yield* run(
        {
          projection: withPlan(
            planAutoReview({
              workflow: "cascade",
              judge: { providerInstanceId: second, model: "gpt-frontier" },
              repair: undefined,
            }),
          ),
          providers: [codexProvider, claudeProvider, { ...codexProvider, instanceId: second }],
          dispatched,
          textGeneration: { generateAutoReview: () => Effect.die("no review may start") },
        },
        (service) => service.autoReview(scope, request).pipe(Effect.flip),
      );
      assert.equal(failure.code, "provider_unavailable");
      assert.deepEqual(dispatched, []);
    }),
  );

  it.effect("tells the lead to handle a rejection itself when no stronger repair exists", () =>
    Effect.gen(function* () {
      const state = {
        projection: withPlan(
          planAutoReview({ workflow: "cascade", judge: reviewer, repair: undefined }),
        ),
      };
      const { judged, repair } = yield* run(
        {
          projection: state.projection,
          state,
          providers: [codexProvider, claudeProvider],
          dispatch: decider(state),
          textGeneration: {
            generateAutoReview: () =>
              Effect.succeed(verdict(1, [{ issue: "Off by one", evidence: "i <= length" }])),
          },
        },
        (service) =>
          Effect.gen(function* () {
            const judged = yield* service.autoReview(scope, request);
            const repair = yield* service
              .autoReview(scope, { ...request, slot: "repair" })
              .pipe(Effect.flip);
            return { judged, repair };
          }),
      );
      assert.equal(judged.verdict, "rejected");
      assert.equal(repair.code, "provider_unavailable");
      assert.include(repair.message, "Handle the findings yourself");
      assert.equal(state.projection.runs[0]?.routing?.review?.starts, 1);
    }),
  );
});
