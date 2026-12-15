import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  AutoModeSettings,
  AutoRouteResult,
  DEFAULT_AUTO_MODE_MAX_CONCURRENT_AGENTS,
  DEFAULT_AUTO_MODE_POLICY,
  DEFAULT_AUTO_MODE_SETTINGS,
  MAX_AUTO_MODE_MAX_CONCURRENT_AGENTS,
  MIN_AUTO_MODE_MAX_CONCURRENT_AGENTS,
  RoutingDecision,
} from "./autoRouting.ts";
import { ProjectId, ProviderInstanceId } from "./index.ts";
import {
  OrchestrationV2Command,
  OrchestrationV2ProviderFailure,
  OrchestrationV2ThreadLaunchInput,
} from "./orchestrationV2.ts";
import {
  OrchestratorMcpCapabilitiesResult,
  OrchestratorMcpCreateThreadsInput,
  OrchestratorMcpDelegateTaskInput,
  OrchestratorMcpFailure,
} from "./orchestratorMcp.ts";
import { ScheduledTaskUpsertInput } from "./scheduledTask.ts";
import { ServerProviderModel } from "./server.ts";
import {
  DEFAULT_SERVER_SETTINGS,
  isNullableProjectSettingsOverride,
  PROJECT_SCOPED_SERVER_SETTING_KEYS,
  resolveProjectAutoModePolicy,
  ServerSettings,
  ServerSettingsPatch,
} from "./settings.ts";

const decodeServerProviderModel = Schema.decodeUnknownSync(ServerProviderModel);
const { plan: _plan, review: _review, recovery: _recovery, ...oldFields } = RoutingDecision.fields;
const decodeLegacyRoutingDecision = Schema.decodeSync(Schema.Struct(oldFields));
const decodeRoutingDecision = Schema.decodeUnknownSync(RoutingDecision);
const decodeAutoRouteResult = Schema.decodeUnknownSync(AutoRouteResult);
const decodeServerSettings = Schema.decodeSync(ServerSettings);
const decodeServerSettingsPatch = Schema.decodeSync(ServerSettingsPatch);
const decodeAutoModeSettings = Schema.decodeSync(AutoModeSettings);
const decodeCommand = Schema.decodeSync(OrchestrationV2Command);
const decodeLaunchInput = Schema.decodeSync(OrchestrationV2ThreadLaunchInput);
const decodeScheduledTaskUpsertInput = Schema.decodeSync(ScheduledTaskUpsertInput);
const decodeDelegateTaskInput = Schema.decodeSync(OrchestratorMcpDelegateTaskInput);
const decodeCreateThreadsInput = Schema.decodeSync(OrchestratorMcpCreateThreadsInput);
const decodeCapabilitiesResult = Schema.decodeSync(OrchestratorMcpCapabilitiesResult);

describe("autoRouting contracts", () => {
  it("decodes ServerProviderModel with and without optional tier", () => {
    const withoutTier = decodeServerProviderModel({
      slug: "custom-model",
      name: "Custom Model",
      isCustom: true,
      capabilities: null,
    });
    expect(withoutTier.tier).toBeUndefined();

    for (const tier of ["frontier", "standard", "fast"] as const) {
      const withTier = decodeServerProviderModel({
        slug: `model-${tier}`,
        name: `Model ${tier}`,
        isCustom: false,
        tier,
        capabilities: null,
      });
      expect(withTier.tier).toBe(tier);
    }

    expect(() =>
      decodeServerProviderModel({
        slug: "bad-tier",
        name: "Bad Tier",
        isCustom: false,
        tier: "ultra",
        capabilities: null,
      }),
    ).toThrow();
  });

  it("decodes RoutingDecision and AutoRouteResult variants", () => {
    const decision = decodeRoutingDecision({
      policy: "balanced",
      role: "implementation",
      demand: "standard",
      reasons: ["tier_match", "usage_headroom", "same_provider_as_parent"],
      consideredCount: 5,
      filteredCount: 2,
      reroutedFrom: {
        providerInstanceId: "codex",
        model: "gpt-5",
        reason: "usage_limit",
      },
    });
    const plan = {
      version: 1,
      dimensions: { reasoning: "high" },
      estimated: true,
      cache: "unknown",
      ownership: "initial",
    };
    const current = decodeRoutingDecision({
      ...decision,
      plan: { ...plan, brief: "private input" },
      recovery: { state: "replaced", runId: "replacement" },
      review: {
        version: 1,
        maxStarts: 2,
        starts: 2,
        slots: [
          {
            id: "correctness",
            state: "completed",
            verdict: "rejected",
            score: 2,
            findings: 1,
            evidence: "private input",
          },
          { id: "regression", state: "timed_out", draft: "private input" },
        ],
      },
    });
    expect(current.plan).toEqual(plan);
    const snapshot = JSON.stringify(current);
    expect(snapshot).not.toContain("private input");
    expect(decodeRoutingDecision(JSON.parse(snapshot))).toEqual(current);
    expect(current.review?.slots.map((slot) => slot.state)).toEqual(["completed", "timed_out"]);
    expect(current.recovery?.state).toBe("replaced");
    expect(new TextEncoder().encode(snapshot).length).toBeLessThan(1024);
    expect(decodeLegacyRoutingDecision(current)).toEqual(decision);
    expect(decision.reroutedFrom?.providerInstanceId).toBe(ProviderInstanceId.make("codex"));
    // A reroute records a code; provider error text has no place in the stored decision.
    expect(() =>
      decodeRoutingDecision({
        ...decision,
        reroutedFrom: {
          providerInstanceId: "codex",
          model: "gpt-5",
          reason: "Plan limit reached.",
        },
      }),
    ).toThrow();

    const selected = decodeAutoRouteResult({
      status: "selected",
      selection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" },
      decision,
      tier: "standard",
      headroomState: "known",
      headroomPercent: 80,
      reasons: ["tier_match", "usage_headroom"],
      consideredCount: 5,
      filteredCount: 2,
      filtered: [
        {
          providerInstanceId: "codex",
          driver: "codex",
          model: "gpt-5",
          reason: "exhausted",
        },
      ],
      alternatives: [
        {
          selection: { instanceId: "claudeAgent", model: "claude-haiku-4-5" },
          tier: "fast",
          headroomState: "known",
          headroomPercent: 80,
          score: 0.7,
        },
      ],
    });
    expect(selected.status).toBe("selected");

    const blocked = decodeAutoRouteResult({
      status: "blocked",
      policy: "quality",
      role: "lead",
      demand: "deep",
      reasons: ["no_model_meets_tier"],
      consideredCount: 1,
      filteredCount: 1,
      filtered: [
        {
          providerInstanceId: "claudeAgent",
          driver: "claudeAgent",
          model: "claude-haiku-4-5",
          reason: "below_required_tier",
        },
      ],
    });
    expect(blocked.status).toBe("blocked");
  });

  it("decodes lead recovery links and the adapter's refusal evidence, and stays readable without them", () => {
    const decodeDecision = Schema.decodeUnknownSync(RoutingDecision);
    const base = {
      policy: "balanced",
      role: "lead",
      demand: "standard",
      reasons: ["rerouted"],
      consideredCount: 2,
      filteredCount: 1,
    };
    expect(
      decodeDecision({
        ...base,
        reroutedFrom: {
          providerInstanceId: "claudeAgent",
          model: "m",
          reason: "usage_limit",
          runId: "run:1",
        },
      }).reroutedFrom?.runId,
    ).toBe("run:1");
    expect(
      decodeDecision({ ...base, recovery: { state: "replaced", runId: "run:2" } }).recovery,
    ).toEqual({
      state: "replaced",
      runId: "run:2",
    });
    expect(
      decodeDecision({ ...base, recovery: { state: "declined", reason: "no_route" } }).recovery,
    ).toEqual({
      state: "declined",
      reason: "no_route",
    });
    expect(() =>
      decodeDecision({ ...base, recovery: { state: "declined", reason: "raw text" } }),
    ).toThrow();
    // An older server or client omits both fields.
    expect(decodeDecision(base).recovery).toBeUndefined();
    const decodeFailure = Schema.decodeUnknownSync(OrchestrationV2ProviderFailure);
    const failure = { class: "usage_limit", message: "Limit.", code: null, retryable: null };
    expect(decodeFailure({ ...failure, rejection: "quota" }).rejection).toBe("quota");
    expect(decodeFailure(failure).rejection).toBeUndefined();
    expect(() => decodeFailure({ ...failure, rejection: "maybe" })).toThrow();
  });

  it("defaults autoMode and defaultModelRouting in ServerSettings and supports project overrides", () => {
    expect(DEFAULT_SERVER_SETTINGS.autoMode).toEqual(DEFAULT_AUTO_MODE_SETTINGS);
    expect(DEFAULT_SERVER_SETTINGS.autoMode.policy).toBe(DEFAULT_AUTO_MODE_POLICY);
    expect(DEFAULT_SERVER_SETTINGS.autoMode.maxConcurrentAgents).toBe(
      DEFAULT_AUTO_MODE_MAX_CONCURRENT_AGENTS,
    );
    expect(DEFAULT_SERVER_SETTINGS.autoMode.excludedProviderInstanceIds).toEqual([]);
    expect(DEFAULT_SERVER_SETTINGS.defaultModelRouting).toBeNull();

    expect(PROJECT_SCOPED_SERVER_SETTING_KEYS).toContain("defaultModelRouting");
    expect(isNullableProjectSettingsOverride("defaultModelRouting")).toBe(true);

    const projectId = ProjectId.make("project-1");
    const decoded = decodeServerSettings({
      autoMode: { policy: "cost_efficient" },
      defaultModelRouting: { mode: "auto", policy: "speed" },
      projectSettingsOverrides: {
        [projectId]: {
          autoModePolicy: "quality",
          defaultModelRouting: null,
        },
      },
    });
    expect(decoded.autoMode).toEqual({
      leadRecovery: true,
      managedReview: true,
      policy: "cost_efficient",
      maxConcurrentAgents: 4,
      excludedProviderInstanceIds: [],
      modelTiers: [],
    });
    expect(DEFAULT_SERVER_SETTINGS.autoMode).toMatchObject({
      leadRecovery: true,
      managedReview: true,
    });
    for (const setting of ["managedReview", "leadRecovery"] as const) {
      expect(decodeServerSettings({ autoMode: { [setting]: false } }).autoMode).toEqual({
        ...DEFAULT_SERVER_SETTINGS.autoMode,
        [setting]: false,
      });
    }
    expect(decoded.defaultModelRouting).toEqual({ mode: "auto", policy: "speed" });
    expect(resolveProjectAutoModePolicy(decoded, projectId)).toBe("quality");
    expect(resolveProjectAutoModePolicy(decoded, ProjectId.make("other"))).toBe("cost_efficient");
    expect(resolveProjectAutoModePolicy(decoded, null)).toBe("cost_efficient");

    const patch = decodeServerSettingsPatch({
      autoMode: { maxConcurrentAgents: 6, excludedProviderInstanceIds: ["codex"] },
      defaultModelRouting: { mode: "auto" },
    });
    expect(patch.autoMode?.maxConcurrentAgents).toBe(6);
    expect(
      decodeServerSettingsPatch({
        autoMode: { modelTiers: [{ providerInstanceId: "cursor", model: "m", tier: "frontier" }] },
      }).autoMode?.modelTiers,
    ).toEqual([{ providerInstanceId: "cursor", model: "m", tier: "frontier" }]);
    expect(patch.defaultModelRouting).toEqual({ mode: "auto" });

    expect(
      decodeAutoModeSettings({ maxConcurrentAgents: MIN_AUTO_MODE_MAX_CONCURRENT_AGENTS })
        .maxConcurrentAgents,
    ).toBe(MIN_AUTO_MODE_MAX_CONCURRENT_AGENTS);
    expect(
      decodeAutoModeSettings({ maxConcurrentAgents: MAX_AUTO_MODE_MAX_CONCURRENT_AGENTS })
        .maxConcurrentAgents,
    ).toBe(MAX_AUTO_MODE_MAX_CONCURRENT_AGENTS);
    expect(() =>
      decodeAutoModeSettings({ maxConcurrentAgents: MIN_AUTO_MODE_MAX_CONCURRENT_AGENTS - 1 }),
    ).toThrow();
    expect(() =>
      decodeAutoModeSettings({ maxConcurrentAgents: MAX_AUTO_MODE_MAX_CONCURRENT_AGENTS + 1 }),
    ).toThrow();
  });

  it("decodes thread.model-routing.set, thread.create, message.dispatch, and launch with modelRouting", () => {
    const setAuto = decodeCommand({
      type: "thread.model-routing.set",
      commandId: "cmd-1",
      threadId: "thread-1",
      modelRouting: { mode: "auto", policy: "balanced" },
    });
    expect(setAuto.type).toBe("thread.model-routing.set");

    const clearAuto = decodeCommand({
      type: "thread.model-routing.set",
      commandId: "cmd-2",
      threadId: "thread-1",
      modelRouting: null,
    });
    expect(clearAuto.type).toBe("thread.model-routing.set");

    const launch = decodeLaunchInput({
      commandId: "cmd-3",
      projectId: "project-1",
      title: "Auto thread",
      modelSelection: { instanceId: "codex", model: "gpt-5" },
      modelRouting: { mode: "auto" },
      runtimeMode: "full-access",
      interactionMode: "default",
      workspaceStrategy: { type: "root" },
    });
    expect(launch.modelRouting).toEqual({ mode: "auto" });

    const scheduled = decodeScheduledTaskUpsertInput({
      title: "Nightly check",
      prompt: "Check status",
      enabled: true,
      schedule: { type: "interval", everyMs: 60_000 },
      projectId: "project-1",
      workspaceStrategy: { type: "root" },
      modelSelection: { instanceId: "codex", model: "gpt-5" },
      modelRouting: { mode: "auto", policy: "cost_efficient" },
      runtimeMode: "full-access",
      interactionMode: "default",
    });
    expect(scheduled.modelRouting).toEqual({ mode: "auto", policy: "cost_efficient" });
  });

  it("decodes delegate_task auto target, create_threads modelRouting, orchestrator_capabilities auto block, and concurrency_limit failure", () => {
    const delegate = decodeDelegateTaskInput({
      task: "Review the diff",
      role: "review",
      target: {
        auto: {
          demand: "deep",
          independentOf: "node-1",
        },
      },
    });
    expect(delegate.target?.auto).toEqual({ demand: "deep", independentOf: "node-1" });

    const createThreads = decodeCreateThreadsInput({
      threads: [
        {
          title: "Auto child",
          prompt: "Investigate",
          modelRouting: { mode: "auto" },
        },
      ],
    });
    expect(createThreads.threads[0]?.modelRouting).toEqual({ mode: "auto" });

    const capabilities = decodeCapabilitiesResult({
      parentThreadId: "thread-1",
      inheritedProviderInstanceId: "claudeAgent",
      inheritedModel: "claude-opus-4-6",
      runtimeMode: "full-access",
      interactionMode: "default",
      auto: {
        policy: "balanced",
        maxConcurrentAgents: 4,
        runningCount: 1,
        availableTiers: ["frontier", "standard", "fast"],
      },
      providers: [],
      features: {
        appOwnedSubagents: true,
        asyncPolling: true,
        cancellation: true,
        batchThreadCreation: true,
        threadManagement: true,
        incrementalThreadRead: true,
        scheduledTasks: true,
        maxBatchThreads: 20,
      },
    });
    expect(capabilities.auto).toEqual({
      policy: "balanced",
      maxConcurrentAgents: 4,
      runningCount: 1,
      availableTiers: ["frontier", "standard", "fast"],
    });

    const failure = new OrchestratorMcpFailure({
      code: "concurrency_limit",
      message: "Maximum concurrent delegated agents reached.",
    });
    expect(failure.code).toBe("concurrency_limit");
  });
});
