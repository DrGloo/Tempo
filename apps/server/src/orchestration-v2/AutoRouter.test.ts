import { assert, describe, it } from "@effect/vitest";
import {
  DEFAULT_SERVER_SETTINGS,
  type ModelTier,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@drgloo/contracts";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import { manifestTierIndex, withInheritedModelTiers } from "../provider/inheritedModelTiers.ts";
import { BUNDLED_MODEL_MANIFEST } from "../provider/ModelManifest.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as AutoRouter from "./AutoRouter.ts";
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
    readonly adapters?: ReadonlyArray<string>;
    readonly settings?: Parameters<typeof ServerSettings.layerTest>[0];
    /** Snapshots a re-probe returns; without it a re-probe changes nothing. */
    readonly refreshed?: ReadonlyArray<ServerProvider>;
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
        ["Fix the typo", "quick", "low", "single"],
        ["Implement a sidebar", "everyday", "medium", "cascade"],
        ["Investigate the race condition", "lead", "high", "critique"],
      ] as const) {
        const result = selected(yield* route({ providers }, { prompt }));
        assert.equal(result.selection.model, slug);
        assert.deepEqual(result.selection.options, [{ id: "depth", value: level }]);
        assert.equal(result.decision.workflow, workflow);
      }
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
