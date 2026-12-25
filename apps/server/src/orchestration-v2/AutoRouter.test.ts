import { assert, describe, it } from "@effect/vitest";
import { type ModelTier } from "@drgloo/contracts/autoRouting";
import { ProjectId } from "@drgloo/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type ServerProvider } from "@drgloo/contracts/server";
import { DEFAULT_SERVER_SETTINGS } from "@drgloo/contracts/settings";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import { manifestTierIndex, withInheritedModelTiers } from "../provider/inheritedModelTiers.ts";
import { BUNDLED_MODEL_MANIFEST } from "../provider/ModelManifest.ts";
import type { ProviderInstance } from "@drgloo/provider-core/server/driver";
import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as AutoQuota from "./AutoQuota.ts";
import * as AutoRouter from "./AutoRouter.ts";
import { ClaudeProviderCapabilities } from "./Adapters/ClaudeAdapter.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";

const projectId = ProjectId.make("project:auto-router");
const cwd = "/work/app";
const now = Date.parse("2026-11-25T12:00:00.000Z");

const model = (slug: string, tier?: ModelTier) => ({
  slug,
  name: slug,
  isCustom: false,
  capabilities: null,
  ...(tier === undefined ? {} : { tier }),
});

const provider = (
  instanceId: string,
  driver: string,
  models: ServerProvider["models"],
  extra: Partial<ServerProvider> = {},
): ServerProvider => ({
  instanceId: ProviderInstanceId.make(instanceId),
  driver: ProviderDriverKind.make(driver),
  enabled: true,
  installed: true,
  version: "test",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-11-25T11:59:00.000Z",
  models,
  slashCommands: [],
  skills: [],
  ...extra,
});

const route = (
  input: {
    readonly providers: ReadonlyArray<ServerProvider>;
    readonly noMcp?: true;
    readonly adapters?: ReadonlyArray<string>;
    readonly settings?: Parameters<typeof ServerSettings.layerTest>[0];
    /** Snapshots a re-probe returns; without it a re-probe changes nothing. */
    readonly refreshed?: ReadonlyArray<ServerProvider>;
    /** Instances whose text generation declares an isolated review; absent, no registry at all. */
    readonly isolated?: ReadonlyArray<string> | undefined;
  },
  request: Partial<AutoRouter.AutoRouteRequest> = {},
) => {
  let snapshots = input.providers;
  return Effect.gen(function* () {
    yield* TestClock.setTime(now);
    const router = yield* AutoRouter.AutoRouter;
    return yield* router.route({
      projectId,
      cwd,
      role: "lead",
      runtimeMode: "full-access",
      interactionMode: "default",
      ...request,
    });
  }).pipe(
    Effect.provide(
      AutoRouter.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            input.isolated === undefined
              ? Layer.empty
              : Layer.mock(ProviderInstanceRegistry.ProviderInstanceRegistry)({
                  listInstances: Effect.succeed(
                    input.providers.map(
                      (entry) =>
                        ({
                          instanceId: entry.instanceId,
                          textGeneration: input.isolated?.includes(entry.instanceId)
                            ? { generateAutoReview: () => Effect.die("unused") }
                            : {},
                        }) as unknown as ProviderInstance,
                    ),
                  ),
                }),
            Layer.mock(ProviderRegistry.ProviderRegistry)({
              getProviders: Effect.sync(() => snapshots),
              refreshInstance: () =>
                Effect.sync(() => {
                  snapshots = input.refreshed ?? snapshots;
                  return snapshots;
                }),
            }),
            ServerSettings.layerTest({
              providerInstances: Object.fromEntries(
                input.providers.map((entry) => [
                  entry.instanceId,
                  { driver: entry.driver, enabled: true },
                ]),
              ),
              ...input.settings,
            }),
            Layer.succeed(
              ProviderAdapterRegistry.ProviderAdapterRegistryV2,
              ProviderAdapterRegistry.ProviderAdapterRegistryV2.of({
                list: () =>
                  Effect.succeed(
                    (input.adapters ?? input.providers.map((entry) => entry.instanceId)).map((id) =>
                      ProviderInstanceId.make(id),
                    ),
                  ),
                ...(input.noMcp
                  ? {
                      getMetadata: () =>
                        Effect.succeed({
                          driver: ProviderDriverKind.make("claudeAgent"),
                          continuationKey: "test",
                          enabled: true,
                          capabilities: {
                            ...ClaudeProviderCapabilities,
                            tools: {
                              ...ClaudeProviderCapabilities.tools,
                              supportsMcpTools: false,
                            },
                          },
                        }),
                    }
                  : {}),
                get: () => Effect.die("unused"),
              }),
            ),
          ),
        ),
      ),
    ),
  );
};

const selected = <A extends { readonly status: string }>(result: A) => {
  assert.equal(result.status, "selected");
  return result as Extract<A, { status: "selected" }>;
};

describe("AutoRouter.route", () => {
  it.effect("expires model refusals at the reported reset or after fifteen minutes", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const quota = yield* AutoQuota.AutoQuota;
      const first = { instanceId: ProviderInstanceId.make("first"), model: "shared" };
      const second = { ...first, instanceId: ProviderInstanceId.make("second") };
      yield* quota.record(first, "2026-11-25T12:01:00.000Z");
      yield* quota.record(second);
      assert.lengthOf(quota.active(now), 2);
      assert.deepEqual(
        quota.active(now + 60_000).map((entry) => entry.providerInstanceId),
        [second.instanceId],
      );
      assert.lengthOf(quota.active(now + 15 * 60_000), 0);
    }).pipe(Effect.provide(AutoQuota.layer)),
  );

  it.effect("checks a committed queue choice without silently substituting another model", () =>
    Effect.gen(function* () {
      const providers = [provider("local", "local", [model("other", "standard")])];
      const committed = { instanceId: ProviderInstanceId.make("local"), model: "withdrawn" };
      assert.equal((yield* route({ providers }, { committed })).status, "blocked");
      assert.equal(
        (yield* route({ providers }, { committed: { ...committed, model: "other" } })).status,
        "selected",
      );
    }),
  );

  it.effect("only plans distinct critics with free slots and honors delegation opt-outs", () =>
    Effect.gen(function* () {
      const providers = [
        provider("local", "local", [
          model("root", "frontier"),
          model("first", "frontier"),
          model("second", "frontier"),
        ]),
      ];
      const prompt = "Debug the deadlock";
      const plan = (input: Partial<AutoRouter.AutoRouteRequest>) =>
        route({ providers, isolated: ["local"] }, { prompt, ...input }).pipe(
          Effect.map((r) => selected(r).decision.workflow),
        );
      const cap = DEFAULT_SERVER_SETTINGS.autoMode.maxConcurrentAgents;
      assert.equal(yield* plan({}), "critique");
      const critics = selected(yield* route({ providers, isolated: ["local"] }, { prompt }))
        .decision.plan?.critics;
      assert.isDefined(critics);
      assert.notEqual(critics?.deep.model, critics?.standard.model);
      const authorModel = { providerInstanceId: ProviderInstanceId.make("local"), model: "root" };
      const standard = selected(
        yield* route(
          { providers },
          {
            role: "review",
            demand: "standard",
            reviewPeer: critics?.deep,
            exclude: { authorModel },
          },
        ),
      );
      assert.equal(standard.selection.model, critics?.standard.model);
      assert.deepEqual(standard.decision.plan?.reviewPeer, critics?.deep);
      assert.deepEqual(standard.decision.authorModel, authorModel);
      const withdrawn = yield* route(
        {
          providers: [
            provider("local", "local", [model("root", "frontier"), model("first", "frontier")]),
          ],
        },
        { role: "review", demand: "standard", reviewPeer: critics?.deep, exclude: { authorModel } },
      );
      assert.equal(withdrawn.status, "blocked");
      assert.equal(yield* plan({ prompt: "Inspect all the files" }), "single");
      const prior = selected(
        yield* route({ providers, isolated: ["local"] }, { prompt, runningAgents: cap - 1 }),
      );
      assert.equal(prior.decision.workflow, "cascade");
      const follow = {
        incumbent: {
          providerInstanceId: prior.selection.instanceId,
          model: prior.selection.model,
          policy: prior.decision.policy,
          demand: prior.decision.demand,
        },
        previousDemand: prior.decision.demand,
        previousDimensions: prior.decision.plan?.dimensions,
        previousWorkflow: prior.decision.workflow,
      };
      assert.equal(yield* plan(follow), "cascade");
      assert.equal(yield* plan({ ...follow, prompt: "Fix the imports" }), "single");
      assert.equal(yield* plan({ runningAgents: cap }), "single");
      assert.equal(yield* plan({ prompt: prompt + " sin agentes" }), "single");
      assert.equal(yield* plan({ prompt: prompt + " No independent reviews." }), "single");
      assert.equal(yield* plan({ prompt: "Fix the unused imports" }), "single");
      const usage = {
        usedTokens: 8000,
        inputTokens: 7500,
        cachedInputTokens: 6000,
        updatedAt: "2026-11-25T11:59:59.000Z",
        promptCacheExpiresAt: "2026-11-25T12:00:01.000Z",
      };
      assert.equal(AutoRouter.cacheEvidence(usage, now).cache, "warm");
      assert.equal(AutoRouter.cacheEvidence(usage, now + 1000).cache, "expired");
      assert.equal(AutoRouter.cacheEvidence(usage, now - 2000).cache, "unknown");
    }),
  );

  it.effect("selects a workflow and only advertised reasoning levels for each step", () =>
    Effect.gen(function* () {
      const models = [
        model("quick", "fast"),
        model("everyday", "standard"),
        model("lead", "frontier"),
        model("critic", "frontier"),
      ].map((entry) => ({
        ...entry,
        capabilities: {
          optionDescriptors: [
            {
              type: "select" as const,
              role: "reasoning" as const,
              id: "depth",
              label: "Depth",
              options: ["low", "medium", "high"].map((id) => ({ id, label: id })),
            },
          ],
        },
      }));
      const providers = [provider("local", "local", models)];
      for (const [prompt, slug, level, workflow] of [
        ["Was ist ein Deadlock?", "quick", "low", "single"],
        ["検索ボタンを追加して", "everyday", "medium", "cascade"],
        ["Investiga la pérdida de datos", "lead", "high", "critique"],
        ["Where is the production incident template?", "quick", "low", "single"],
        ["What is a deadlock?", "quick", "low", "single"],
        ["Why does the session disappear after failover?", "lead", "high", "critique"],
        ["Where is the authentication middleware?", "quick", "low", "single"],
        ["What is the root cause of this production incident?", "lead", "high", "critique"],
        ["Inspect the distributed migration for data loss", "lead", "high", "critique"],
        ["Fix the typo", "quick", "low", "single"],
        ["Implement a sidebar", "everyday", "medium", "cascade"],
        ["Investigate the race condition", "lead", "high", "critique"],
      ] as const) {
        const result = selected(yield* route({ providers, isolated: ["local"] }, { prompt }));
        assert.equal(result.selection.model, slug);
        assert.deepEqual(result.selection.options, [{ id: "depth", value: level }]);
        assert.equal(result.decision.workflow, workflow);
      }
      const action = selected(
        yield* route(
          { providers },
          {
            prompt: "Fix it.",
            previousDemand: "deep",
            previousDimensions: { reasoning: "high", debugging: "high" },
          },
        ),
      );
      assert.equal(action.decision.demand, "deep");
      assert.equal(action.decision.plan?.dimensions.debugging, "high");
      assert.equal(action.decision.plan?.dimensions.generation, "high");
      const limited = selected(
        yield* route(
          { providers },
          { prompt: "Debug the deadlock", modelRouting: { mode: "auto", policy: "speed" } },
        ),
      );
      assert.equal(limited.decision.workflow, "single");
      const solo = selected(
        yield* route(
          { providers: [provider("local", "local", [model("only", "frontier")])] },
          { prompt: "Debug the deadlock" },
        ),
      );
      assert.equal(solo.decision.workflow, "single");
    }),
  );

  it.effect("plans managed review slots only with isolated reviewers", () =>
    Effect.gen(function* () {
      const providers = [
        provider("isolated", "claudeAgent", [
          model("quick", "fast"),
          model("everyday", "standard"),
          model("lead", "frontier"),
          model("critic", "frontier"),
        ]),
        provider("open", "codex", [model("tooled", "frontier"), model("helper", "standard")]),
      ];
      const managed = { autoMode: { ...DEFAULT_SERVER_SETTINGS.autoMode, managedReview: true } };
      const draft = { prompt: "Implement a sidebar" };

      const advisory = selected(
        yield* route(
          {
            providers,
            isolated: ["isolated"],
            settings: { autoMode: { ...DEFAULT_SERVER_SETTINGS.autoMode, managedReview: false } },
          },
          draft,
        ),
      );
      assert.equal(advisory.decision.workflow, "cascade");
      assert.isUndefined(advisory.decision.review);
      const unsupported = selected(
        yield* route({ providers, settings: managed, isolated: ["isolated"], noMcp: true }, draft),
      );
      assert.equal(unsupported.decision.workflow, "single");
      assert.isUndefined(unsupported.decision.review);

      // No adapter declares isolation, so managed review fails closed to single.
      for (const isolated of [undefined, []]) {
        const closed = selected(yield* route({ providers, settings: managed, isolated }, draft));
        assert.equal(closed.decision.workflow, "single");
        assert.isUndefined(closed.decision.review);
      }

      const cascade = selected(
        yield* route({ providers, settings: managed, isolated: ["isolated"] }, draft),
      );
      assert.equal(cascade.decision.workflow, "cascade");
      const [judge, repair] = cascade.decision.review?.slots ?? [];
      assert.equal(judge?.id, "judge");
      assert.equal(judge?.reviewer?.providerInstanceId, "isolated");
      assert.notEqual(judge?.reviewer?.model, cascade.selection.model);
      assert.equal(repair?.id, "repair");
      assert.equal(repair?.state, "planned");
      assert.equal(repair?.reviewer?.providerInstanceId, "isolated");
      assert.include(["lead", "critic"], repair?.reviewer?.model);
      assert.notEqual(repair?.reviewer?.model, judge?.reviewer?.model);
      assert.equal(cascade.decision.review?.maxStarts, 2);

      const critique = selected(
        yield* route(
          { providers, settings: managed, isolated: ["isolated"] },
          { prompt: "Investigate the race condition" },
        ),
      );
      assert.equal(critique.decision.workflow, "critique");
      const critics = critique.decision.plan?.critics;
      assert.deepEqual(
        critique.decision.review?.slots.map((slot) => [slot.id, slot.reviewer]),
        [
          ["correctness", critics?.deep],
          ["regression", critics?.standard],
        ],
      );
      for (const slot of critique.decision.review?.slots ?? []) {
        assert.equal(slot.reviewer?.providerInstanceId, "isolated");
      }
    }),
  );

  it.effect("keeps the root or blocks when no adapter can attest to a context transfer", () =>
    Effect.gen(function* () {
      const root = provider("root", "local", [model("fast", "fast")]);
      const other = provider("other", "other", [model("expert", "frontier")]);
      const request = {
        prompt: "Investigate the race condition",
        incumbent: {
          providerInstanceId: root.instanceId,
          model: "fast",
          policy: "balanced",
          demand: "light",
        },
      } as const;
      const continued = selected(yield* route({ providers: [root, other] }, request));
      assert.equal(continued.selection.instanceId, root.instanceId);
      assert.equal((yield* route({ providers: [other] }, request)).status, "blocked");
      const fresh = selected(yield* route({ providers: [other] }, { prompt: request.prompt }));
      assert.equal(fresh.selection.instanceId, other.instanceId);
    }),
  );

  it.effect("routes among the models the run's folder lists", () =>
    Effect.gen(function* () {
      const opencode = provider("opencode", "opencode", [model("machine/fast", "fast")], {
        workspaceSnapshots: [
          {
            cwd,
            checkedAt: "2026-11-25T11:59:00.000Z",
            slashCommands: [],
            skills: [],
            models: [model("project/strong", "standard")],
          },
        ],
      });
      const inFolder = selected(
        yield* route({ providers: [opencode] }, { role: "implementation", demand: "standard" }),
      );
      assert.equal(inFolder.selection.model, "project/strong");
      // Elsewhere there is no snapshot, so the machine's models apply.
      const elsewhere = yield* route(
        { providers: [opencode] },
        { role: "implementation", demand: "standard", cwd: "/other" },
      );
      assert.equal(elsewhere.status, "blocked");
    }),
  );

  it.effect("filters only the instances with no registered adapter", () =>
    Effect.gen(function* () {
      const result = selected(
        yield* route({
          providers: [
            provider("claude", "claudeAgent", [model("opus", "frontier")]),
            provider("claude-work", "claudeAgent", [model("opus", "frontier")]),
          ],
          adapters: ["claude-work"],
        }),
      );
      assert.equal(result.selection.instanceId, "claude-work");
      assert.deepInclude(result.filtered, {
        providerInstanceId: ProviderInstanceId.make("claude"),
        driver: ProviderDriverKind.make("claudeAgent"),
        reason: "no_adapter",
      });
    }),
  );

  it.effect("marks usage stale against twice the resolved provider refresh interval", () =>
    Effect.gen(function* () {
      const providers = [
        provider("codex", "codex", [model("gpt", "frontier")], {
          usageLimits: {
            checkedAt: "2026-11-25T11:45:00.000Z",
            windows: [{ id: "primary", kind: "session", label: "Session", usedPercent: 10 }],
          },
        }),
      ];
      // The default 5 minute refresh makes 15 minute old usage stale.
      assert.equal(selected(yield* route({ providers })).headroomState, "stale");
      const slow = selected(
        yield* route({
          providers,
          settings: {
            backgroundActivity: {
              schemaVersion: 1,
              profile: "custom",
              baseProfile: "balanced",
              overrides: { providerHealthRefreshInterval: Duration.minutes(15) },
            },
          },
        }),
      );
      assert.equal(slow.headroomState, "known");
    }),
  );

  it.effect("routes a lead with its policy's lead demand and the thread's policy", () =>
    Effect.gen(function* () {
      const providers = [
        provider("claude", "claudeAgent", [model("opus", "frontier"), model("sonnet", "standard")]),
      ];
      const balanced = selected(yield* route({ providers }));
      assert.equal(balanced.decision.demand, "deep");
      assert.equal(balanced.selection.model, "opus");
      const cheap = selected(
        yield* route({ providers }, { modelRouting: { mode: "auto", policy: "cost_efficient" } }),
      );
      assert.equal(cheap.decision.policy, "cost_efficient");
      assert.equal(cheap.decision.demand, "standard");
      assert.equal(cheap.selection.model, "sonnet");
    }),
  );

  it.effect("re-probes a provider filtered for status once before a delegated route gives up", () =>
    Effect.gen(function* () {
      const stale = provider("codex", "codex", [model("gpt-5.5", "standard")], {
        auth: { status: "unauthenticated" },
      });
      const routed = selected(
        yield* route(
          { providers: [stale], refreshed: [{ ...stale, auth: { status: "authenticated" } }] },
          { role: "implementation", demand: "standard" },
        ),
      );
      assert.equal(routed.selection.model, "gpt-5.5");

      const still = yield* route(
        { providers: [stale] },
        { role: "implementation", demand: "standard" },
      );
      assert.equal(still.status, "blocked");
    }),
  );

  it.effect("passes the run's interaction mode to the filter", () =>
    Effect.gen(function* () {
      const result = yield* route(
        {
          providers: [
            provider("antigravity", "antigravity", [model("gemini", "frontier")], {
              showInteractionModeToggle: false,
            }),
          ],
        },
        { interactionMode: "plan" },
      );
      assert.equal(result.status, "blocked");
      assert.equal(result.filtered[0]?.reason, "interaction_mode_unsupported");
    }),
  );

  it.effect("lets OpenCode models that are rated models win when Claude cannot take the work", () =>
    Effect.gen(function* () {
      const claude = provider("claude", "claudeAgent", [
        model("claude-opus-5-5", "frontier"),
        model("claude-sonnet-5-5", "standard"),
      ]);
      const unrated = provider("opencode", "opencode", [
        model("github-copilot/claude-sonnet-5.5"),
        model("github-copilot/gpt-6.1-terra"),
        model("opencode/big-pickle-free"),
      ]);
      const index = manifestTierIndex(BUNDLED_MODEL_MANIFEST);
      const inherited = withInheritedModelTiers(unrated, index);
      const work = { role: "implementation", demand: "standard" } as const;
      const exclude = {
        providerInstanceIds: [ProviderInstanceId.make("claude")],
      };

      const before = yield* route({ providers: [unrated] }, { ...work, exclude });
      assert.equal(before.status, "selected");
      assert.equal(
        before.status === "selected" && before.decision.reasons.includes("unknown_capability"),
        true,
      );

      const after = selected(
        yield* route({ providers: [claude, inherited] }, { ...work, exclude }),
      );
      assert.equal(after.selection.model, "github-copilot/claude-sonnet-5.5");
      assert.equal(after.decision.reasons.includes("unknown_capability"), false);

      const deep = yield* route(
        { providers: [claude, inherited] },
        { role: "implementation", demand: "deep", exclude },
      );
      assert.equal(deep.status, "blocked");

      const rated = selected(
        yield* route(
          {
            providers: [unrated],
            settings: {
              autoMode: {
                ...DEFAULT_SERVER_SETTINGS.autoMode,
                modelTiers: [
                  {
                    providerInstanceId: ProviderInstanceId.make("opencode"),
                    model: "opencode/big-pickle-free",
                    tier: "standard",
                  },
                ],
              },
            },
          },
          {
            ...work,
            exclude: {
              models: [
                {
                  providerInstanceId: ProviderInstanceId.make("opencode"),
                  model: "github-copilot/claude-sonnet-5.5",
                },
                {
                  providerInstanceId: ProviderInstanceId.make("opencode"),
                  model: "github-copilot/gpt-6.1-terra",
                },
              ],
            },
          },
        ),
      );
      assert.equal(rated.selection.model, "opencode/big-pickle-free");
      assert.equal(rated.decision.reasons.includes("unknown_capability"), false);

      const review = selected(
        yield* route(
          { providers: [claude, inherited] },
          {
            role: "review",
            demand: "standard",
            exclude: {
              authorModel: {
                providerInstanceId: ProviderInstanceId.make("claude"),
                model: "claude-sonnet-5-5",
              },
            },
          },
        ),
      );
      assert.equal(review.selection.instanceId, "opencode");
    }),
  );
});
