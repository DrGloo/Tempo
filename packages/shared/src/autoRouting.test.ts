import {
  type AutoRouteInput,
  type AutoRouteResult,
  type ModelTier,
} from "@drgloo/contracts/autoRouting";
import { ProviderDriverKind, ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type ServerProviderUsageWindow } from "@drgloo/contracts/providerUsageLimits";
import { type ServerProvider, type ServerProviderModel } from "@drgloo/contracts/server";
import { DEFAULT_SERVER_SETTINGS } from "@drgloo/contracts/settings";
import { describe, expect, it } from "vite-plus/test";

import { autoLeadDemandForPolicy, routeAuto } from "./autoRouting.ts";

const now = Date.parse("2026-09-03T12:00:00.000Z");
const fresh = "2026-09-03T11:58:00.000Z";

const id = (value: string) => ProviderInstanceId.make(value);

function model(
  slug: string,
  tier?: ModelTier,
  extra: Partial<ServerProviderModel> = {},
): ServerProviderModel {
  return {
    slug,
    name: slug,
    isCustom: false,
    capabilities: null,
    ...(tier ? { tier } : {}),
    ...extra,
  };
}

function used(
  usedPercent: number,
  extra: Partial<ServerProviderUsageWindow> = {},
): ServerProviderUsageWindow {
  return { id: "five_hour", kind: "session", label: "Session", usedPercent, ...extra };
}

function provider(
  name: string,
  models: ServerProviderModel[],
  extra: Partial<ServerProvider> & {
    windows?: ServerProviderUsageWindow[];
    checkedAt?: string;
  } = {},
): ServerProvider {
  const { windows, checkedAt, ...rest } = extra;
  return {
    instanceId: id(name),
    driver: ProviderDriverKind.make(name),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: fresh,
    models,
    slashCommands: [],
    skills: [],
    ...(windows ? { usageLimits: { checkedAt: checkedAt ?? fresh, windows } } : {}),
    ...rest,
  } as ServerProvider;
}

function route(providers: ServerProvider[], overrides: Partial<AutoRouteInput> = {}) {
  const base = overrides.settings ?? DEFAULT_SERVER_SETTINGS;
  const configured = Object.fromEntries(
    providers.map((entry) => [entry.instanceId, { driver: entry.driver, enabled: true }]),
  );
  return routeAuto({
    providers,
    projectId: null,
    now,
    role: "implementation",
    demand: "standard",
    ...overrides,
    settings: { ...base, providerInstances: { ...configured, ...base.providerInstances } },
  });
}

function selected(result: AutoRouteResult) {
  if (result.status !== "selected") throw new Error(`expected selected, got ${result.status}`);
  return result;
}

const claude = () => provider("claude", [model("opus", "frontier"), model("sonnet", "standard")]);

describe("routeAuto filter", () => {
  it("is deterministic", () => {
    const providers = [claude(), provider("codex", [model("gpt", "frontier")])];
    expect(route(providers)).toEqual(route(providers));
  });

  it("does not select an unauthenticated top-tier model and records why", () => {
    const result = selected(
      route([
        provider("codex", [model("gpt", "frontier")], { auth: { status: "unauthenticated" } }),
        provider("claude", [model("sonnet", "standard")]),
      ]),
    );
    expect(result.selection.model).toBe("sonnet");
    expect(result.filtered).toContainEqual(expect.objectContaining({ reason: "unauthenticated" }));
  });

  it.each([
    ["disabled", { enabled: false }],
    ["not_installed", { installed: false }],
    ["error", { status: "error" }],
    ["unavailable", { availability: "unavailable" }],
  ] as const)("filters a %s provider", (reason, extra) => {
    const result = route([provider("x", [model("m", "standard")], extra)]);
    expect(result).toMatchObject({ status: "blocked", filtered: [{ reason }] });
  });

  it("filters an instance with no registered orchestration adapter, per instance", () => {
    const second = provider("claude-work", [model("opus", "frontier")], {
      driver: ProviderDriverKind.make("claude"),
    });
    const result = selected(
      route([claude(), second], { supportedAdapterInstanceIds: new Set([id("claude-work")]) }),
    );
    expect(result.selection.instanceId).toBe("claude-work");
    expect(result.filtered).toContainEqual(
      expect.objectContaining({ providerInstanceId: "claude", reason: "no_adapter" }),
    );
  });

  it("filters a broken CLI version and selects another candidate", () => {
    const broken = provider("codex", [model("gpt", "frontier")], {
      compatibilityAdvisory: {
        status: "broken",
        message: null,
        recommendedVersion: null,
        recommendedRange: null,
      },
    });
    const result = selected(route([broken, claude()], { demand: "deep" }));
    expect(result.selection.instanceId).toBe("claude");
    expect(result.filtered).toContainEqual(
      expect.objectContaining({ providerInstanceId: "codex", reason: "incompatible_version" }),
    );
  });

  it("does not filter a version that is only behind or unsupported", () => {
    const graceful = provider("codex", [model("gpt", "standard")], {
      compatibilityAdvisory: {
        status: "unsupported",
        message: null,
        recommendedVersion: null,
        recommendedRange: null,
      },
    });
    expect(selected(route([graceful])).selection.instanceId).toBe("codex");
  });

  it("never selects a hidden model, but keeps a hidden custom one", () => {
    const providers = [
      provider("claude", [
        model("opus", "frontier"),
        model("sonnet", "standard"),
        model("mine", "standard", { isCustom: true }),
      ]),
    ];
    const settings = {
      ...DEFAULT_SERVER_SETTINGS,
      providerModelPreferences: {
        [id("claude")]: { hiddenModels: ["sonnet", "mine"], modelOrder: [] },
      },
    };
    const result = selected(route(providers, { settings }));
    expect(result.selection.model).toBe("mine");
    expect(result.filtered).toContainEqual(
      expect.objectContaining({ model: "sonnet", reason: "hidden" }),
    );
  });

  it("selects a provider with a plan toggle for a plan-mode run", () => {
    const noPlan = provider("antigravity", [model("gemini", "frontier", { isDefault: true })], {
      showInteractionModeToggle: false,
    });
    const withPlan = provider("claude", [model("opus", "frontier")], {
      showInteractionModeToggle: true,
    });
    const result = selected(route([noPlan, withPlan], { interactionMode: "plan" }));
    expect(result.selection.instanceId).toBe("claude");
    expect(result.filtered).toContainEqual(
      expect.objectContaining({
        providerInstanceId: "antigravity",
        reason: "interaction_mode_unsupported",
      }),
    );
    expect(selected(route([noPlan, withPlan])).selection.instanceId).toBe("antigravity");
  });

  it("blocks a plan-mode run when no provider can plan", () => {
    const noPlan = provider("antigravity", [model("gemini", "frontier")], {
      showInteractionModeToggle: false,
    });
    expect(route([noPlan], { interactionMode: "plan" })).toMatchObject({
      status: "blocked",
      filtered: [{ reason: "interaction_mode_unsupported" }],
    });
  });

  it("lists a usable provider without models as no_models", () => {
    const result = selected(route([provider("empty", []), claude()]));
    expect(result.filtered).toContainEqual({
      providerInstanceId: "empty",
      driver: "empty",
      reason: "no_models",
    });
  });

  it("filters a provider disabled for the project", () => {
    const projectId = "p1" as never;
    const result = route([provider("x", [model("m", "standard")])], {
      projectId,
      settings: {
        ...DEFAULT_SERVER_SETTINGS,
        projectSettingsOverrides: {
          p1: { providerInstances: { x: { enabled: false } } },
        } as never,
      },
    });
    expect(result).toMatchObject({ status: "blocked", filtered: [{ reason: "project_disabled" }] });
  });

  it("never selects a provider the user excluded from Auto", () => {
    const result = selected(
      route([claude(), provider("codex", [model("gpt", "standard")])], {
        settings: {
          ...DEFAULT_SERVER_SETTINGS,
          autoMode: {
            ...DEFAULT_SERVER_SETTINGS.autoMode,
            excludedProviderInstanceIds: [id("claude")],
          },
        },
      }),
    );
    expect(result.selection.instanceId).toBe("codex");
    expect(result.filtered.filter((entry) => entry.reason === "excluded")).toHaveLength(1);
  });

  it("filters legacy models", () => {
    const result = route([
      provider("x", [model("old", "frontier", { isLegacy: true }), model("new", "standard")]),
    ]);
    expect(selected(result).selection.model).toBe("new");
    expect(selected(result).filtered).toContainEqual(
      expect.objectContaining({ model: "old", reason: "legacy" }),
    );
  });

  it("filters an exhausted window but not one that has reset", () => {
    const exhausted = provider("a", [model("m", "standard")], {
      windows: [used(100, { resetsAt: "2026-09-03T14:00:00.000Z" })],
    });
    expect(route([exhausted])).toMatchObject({
      status: "blocked",
      filtered: [{ reason: "exhausted" }],
    });
    const reset = provider("a", [model("m", "standard")], {
      windows: [used(100, { resetsAt: "2026-09-03T11:00:00.000Z" })],
    });
    const result = selected(route([reset]));
    expect(result.filtered).toEqual([]);
    expect(result.headroomPercent).toBe(100);
  });

  it("blocks instead of downgrading a deep task with only fast models", () => {
    const result = route([provider("x", [model("m", "fast")])], { demand: "deep" });
    expect(result).toMatchObject({ status: "blocked", reasons: ["no_model_meets_tier"] });
  });

  it("says every provider is excluded when the project disables all connected ones", () => {
    const projectId = "p1" as never;
    const result = route(
      [
        provider("x", [model("m", "standard")]),
        provider("y", [model("m", "standard")]),
        provider("z", [model("m", "standard")], { auth: { status: "unauthenticated" } }),
      ],
      {
        projectId,
        settings: {
          ...DEFAULT_SERVER_SETTINGS,
          autoMode: {
            ...DEFAULT_SERVER_SETTINGS.autoMode,
            excludedProviderInstanceIds: [id("y")],
          },
          projectSettingsOverrides: {
            p1: { providerInstances: { x: { enabled: false } } },
          } as never,
        },
      },
    );
    expect(result).toMatchObject({ status: "blocked", reasons: ["all_providers_excluded"] });
  });

  it("does not call an unhealthy provider excluded", () => {
    expect(route([provider("x", [model("m", "standard")], { status: "error" })])).toMatchObject({
      status: "blocked",
      reasons: ["no_qualifying_candidates"],
    });
  });

  it("blocks without throwing when no providers are connected", () => {
    expect(route([])).toMatchObject({ status: "blocked", reasons: ["no_connected_providers"] });
    expect(
      route([provider("x", [model("m", "standard")], { auth: { status: "unauthenticated" } })]),
    ).toMatchObject({ status: "blocked", reasons: ["no_connected_providers"] });
  });
});

describe("routeAuto unknown tier", () => {
  it("selects a sentinel-only provider for standard demand and says capability is unknown", () => {
    const result = selected(route([provider("fx", [model("default")])]));
    expect(result.selection.model).toBe("default");
    expect(result.reasons).toContain("unknown_capability");
  });

  it("selects it for light demand too", () => {
    expect(selected(route([provider("fx", [model("default")])], { demand: "light" })).status).toBe(
      "selected",
    );
  });

  it("blocks deep demand when the only candidate has no tier", () => {
    expect(route([provider("fx", [model("default")])], { demand: "deep" }).status).toBe("blocked");
  });

  it("ranks unknown below a known model of matching tier", () => {
    const result = selected(
      route([provider("fx", [model("default", undefined, { isDefault: true })]), claude()]),
    );
    expect(result.selection.model).toBe("sonnet");
  });
});

describe("routeAuto user-rated models", () => {
  const rated = (tier: ModelTier, slug = "m") => ({
    settings: {
      ...DEFAULT_SERVER_SETTINGS,
      autoMode: {
        ...DEFAULT_SERVER_SETTINGS.autoMode,
        modelTiers: [{ providerInstanceId: id("x"), model: slug, tier }],
      },
    },
  });

  it("gives deep work to an untiered model the user rated strongest", () => {
    const result = selected(
      route([provider("x", [model("m")])], { demand: "deep", ...rated("frontier") }),
    );
    expect(result.selection).toEqual({ instanceId: "x", model: "m" });
    expect(result.tier).toBe("frontier");
    expect(result.reasons).toContain("tier_match");
    expect(result.reasons).not.toContain("unknown_capability");
  });

  it("applies the rating only to the named instance and model", () => {
    const providers = [provider("x", [model("other")]), provider("y", [model("m")])];
    expect(route(providers, { demand: "deep", ...rated("frontier") }).status).toBe("blocked");
  });

  it("keeps a reported tier over the user's rating", () => {
    const result = route([provider("x", [model("m", "fast")])], {
      demand: "deep",
      ...rated("frontier"),
    });
    expect(result.status).toBe("blocked");
  });
});

describe("routeAuto headroom", () => {
  it("known room beats unknown", () => {
    const result = selected(
      route([
        provider("a", [model("m", "standard")]),
        provider("b", [model("m", "standard")], { windows: [used(20)] }),
      ]),
    );
    expect(result.selection.instanceId).toBe("b");
    expect(result.reasons).toContain("usage_headroom");
  });

  it("unknown beats nearly exhausted", () => {
    const result = selected(
      route([
        provider("a", [model("m", "standard")], { windows: [used(97)] }),
        provider("b", [model("m", "standard")]),
      ]),
    );
    expect(result.selection.instanceId).toBe("b");
    expect(result.reasons).toContain("unknown_usage");
    expect(result.headroomState).toBe("unknown");
  });

  it("scores a failed probe from the windows live turns reported", () => {
    const failed = (name: string, usedPercent: number) =>
      provider(name, [model("m", "standard")], {
        usageLimits: {
          checkedAt: fresh,
          windows: [used(usedPercent)],
          unavailable: { reason: "probeFailed" },
        },
      });
    const result = selected(route([failed("a", 95), failed("b", 70)]));
    expect(result.selection.instanceId).toBe("b");
    expect(result.headroomState).toBe("known");
    expect(result.headroomPercent).toBe(30);
  });

  it("treats an unsupported report as unknown even with windows", () => {
    const unsupported = provider("a", [model("m", "standard")], {
      usageLimits: {
        checkedAt: fresh,
        windows: [used(10)],
        unavailable: { reason: "unsupported" },
      },
    });
    expect(selected(route([unsupported])).headroomState).toBe("unknown");
  });

  it("scores a Cursor auto model only on windows that can stop it", () => {
    const cursor = provider("cursor", [model("auto", "standard")], {
      windows: [
        used(100, { id: "autoPercentUsed" }),
        used(10, { id: "apiPercentUsed" }),
        used(100, { id: "totalPercentUsed" }),
      ],
    });
    const result = selected(route([cursor]));
    expect(result.filtered).toEqual([]);
    expect(result.headroomPercent).toBe(90);
  });

  it("marks usage stale against the threshold the caller passes", () => {
    const recent = provider("a", [model("m", "standard")], {
      windows: [used(30)],
      checkedAt: "2026-09-03T11:50:00.000Z",
    });
    expect(selected(route([recent])).headroomState).toBe("known");
    const result = selected(route([recent], { staleAfterMs: 5 * 60_000 }));
    expect(result.headroomState).toBe("stale");
    expect(result.reasons).toContain("stale_usage");
  });

  it("treats a failed probe as unknown", () => {
    const failed = provider("a", [model("m", "standard")], {
      usageLimits: { checkedAt: fresh, windows: [], unavailable: { reason: "probeFailed" } },
    });
    expect(selected(route([failed])).headroomState).toBe("unknown");
  });

  it("uses stale usage and flags it", () => {
    const result = selected(
      route([
        provider("a", [model("m", "standard")], {
          windows: [used(30)],
          checkedAt: "2026-09-03T11:40:00.000Z",
        }),
      ]),
    );
    expect(result.headroomState).toBe("stale");
    expect(result.headroomPercent).toBe(70);
    expect(result.reasons).toContain("stale_usage");
  });

  it("derives headroom from the most-used applicable window", () => {
    const result = selected(
      route([
        provider("a", [model("m", "standard")], {
          windows: [used(20), used(60, { id: "weekly" }), used(95, { modelIds: ["other"] })],
        }),
      ]),
    );
    expect(result.headroomPercent).toBe(40);
  });
});

describe("routeAuto frontier scarcity", () => {
  const spent = () =>
    provider("a", [model("opus", "frontier"), model("sonnet", "standard")], {
      windows: [used(92, { modelIds: ["opus"] })],
    });

  it("preserves a nearly spent frontier model for light work", () => {
    const result = selected(route([spent()], { demand: "light", policy: "quality" }));
    expect(result.selection.model).toBe("sonnet");
    expect(result.reasons).toContain("frontier_preserved");
  });

  it("preserves it for standard work too", () => {
    expect(selected(route([spent()], { policy: "quality" })).selection.model).toBe("sonnet");
  });

  it("still allows it for deep work", () => {
    const only = provider("a", [model("opus", "frontier")], { windows: [used(92)] });
    expect(selected(route([only], { demand: "deep" })).selection.model).toBe("opus");
  });

  it("uses the scarce frontier model when nothing else qualifies", () => {
    const only = provider("a", [model("opus", "frontier")], { windows: [used(92)] });
    expect(selected(route([only], { demand: "light" })).selection.model).toBe("opus");
  });
});

describe("routeAuto nearly spent models", () => {
  const spentParent = () =>
    provider("a", [model("opus", "frontier"), model("sonnet", "standard")], {
      windows: [used(92)],
    });

  it("moves standard work to another provider with room, even an untiered one", () => {
    const result = selected(
      route([spentParent(), provider("b", [model("m")])], { parentProviderInstanceId: id("a") }),
    );
    expect(result.selection.instanceId).toBe("b");
    expect(result.reasons).toContain("unknown_capability");
  });

  it("moves deep work to another frontier model with room", () => {
    const result = selected(
      route([spentParent(), provider("b", [model("m", "frontier")], { windows: [used(50)] })], {
        demand: "deep",
        parentProviderInstanceId: id("a"),
      }),
    );
    expect(result.selection.instanceId).toBe("b");
    expect(result.reasons).not.toContain("frontier_preserved");
  });

  it("keeps the parent's provider while it has room", () => {
    const result = selected(
      route(
        [
          provider("a", [model("sonnet", "standard")], { windows: [used(70)] }),
          provider("b", [model("m")]),
        ],
        { parentProviderInstanceId: id("a") },
      ),
    );
    expect(result.selection.instanceId).toBe("a");
  });

  it("still routes when every candidate is nearly spent", () => {
    const result = selected(
      route([spentParent(), provider("b", [model("m", "standard")], { windows: [used(99)] })], {
        parentProviderInstanceId: id("a"),
      }),
    );
    expect(result.selection).toEqual({ instanceId: "a", model: "sonnet" });
  });
});

describe("routeAuto policies", () => {
  const both = () => [claude()];

  it("quality picks frontier for standard work", () => {
    expect(selected(route(both(), { policy: "quality" })).selection.model).toBe("opus");
  });

  it("cost efficient picks standard for the same task", () => {
    expect(selected(route(both(), { policy: "cost_efficient" })).selection.model).toBe("sonnet");
  });

  it("a policy cannot bypass the filter", () => {
    const limited = provider("a", [model("opus", "frontier"), model("sonnet", "standard")], {
      windows: [used(100, { modelIds: ["opus"] })],
    });
    for (const policy of ["balanced", "quality", "speed", "cost_efficient"] as const) {
      expect(selected(route([limited], { policy })).selection.model).toBe("sonnet");
    }
    expect(selected(route(both(), { policy: "speed" })).decision.policy).toBe("speed");
  });

  it("defaults the lead demand from policy", () => {
    expect(autoLeadDemandForPolicy()).toBe("deep");
    expect(autoLeadDemandForPolicy("quality")).toBe("deep");
    expect(autoLeadDemandForPolicy("speed")).toBe("standard");
    expect(autoLeadDemandForPolicy("cost_efficient")).toBe("standard");
  });

  it("favors the parent's provider as a continuity nudge", () => {
    const result = selected(
      route([provider("a", [model("m", "standard")]), provider("b", [model("m", "standard")])], {
        parentProviderInstanceId: id("b"),
      }),
    );
    expect(result.selection.instanceId).toBe("b");
    expect(result.reasons).toContain("same_provider_as_parent");
  });
});

describe("routeAuto tie-breaks", () => {
  it("prefers the provider's default model, then stable order", () => {
    const withDefault = selected(
      route([provider("a", [model("x", "standard"), model("y", "standard", { isDefault: true })])]),
    );
    expect(withDefault.selection.model).toBe("y");
    expect(withDefault.reasons).toContain("default_model_tiebreak");
    const stable = selected(
      route([provider("a", [model("x", "standard")]), provider("b", [model("x", "standard")])]),
    );
    expect(stable.selection.instanceId).toBe("a");
  });
});

describe("routeAuto review independence", () => {
  const two = () => [
    provider("a", [model("opus", "frontier")]),
    provider("b", [model("gpt", "frontier")]),
  ];
  const author = { providerInstanceId: id("a"), model: "opus" };

  it("reviews with a different model when one qualifies", () => {
    const result = selected(
      route(two(), { role: "review", demand: "deep", exclude: { authorModel: author } }),
    );
    expect(result.selection).toEqual({ instanceId: "b", model: "gpt" });
    expect(result.reasons).toContain("review_independence");
    expect(result.filtered).toContainEqual(expect.objectContaining({ reason: "author_excluded" }));
  });

  it("falls back to the author's model when it is the only candidate", () => {
    const result = selected(
      route([two()[0]!], { role: "review", demand: "deep", exclude: { authorModel: author } }),
    );
    expect(result.selection.model).toBe("opus");
    expect(result.reasons).toContain("no_independent_model");
  });

  it("does not apply the rule to other roles", () => {
    const result = selected(route(two(), { exclude: { authorModel: author }, demand: "deep" }));
    expect(result.selection.model).toBe("opus");
    expect(result.reasons).not.toContain("review_independence");
  });

  it("treats the same model on a second account as the author", () => {
    const work = provider("claude-work", [model("opus", "frontier")], {
      driver: ProviderDriverKind.make("claude"),
    });
    const result = selected(
      route(
        [
          provider("claude", [model("opus", "frontier")]),
          work,
          provider("codex", [model("gpt", "frontier")]),
        ],
        {
          role: "review",
          demand: "deep",
          exclude: { authorModel: { providerInstanceId: id("claude"), model: "opus" } },
        },
      ),
    );
    expect(result.selection.instanceId).toBe("codex");
    expect(result.filtered.filter((entry) => entry.reason === "author_excluded")).toHaveLength(2);
  });
});

describe("routeAuto lead", () => {
  it.each(["balanced", "speed", "cost_efficient", "quality"] as const)(
    "replays ownership through quota churn under %s",
    (policy) => {
      const root = (percent: number) =>
        provider("root", [model("owner", "frontier")], { windows: [used(percent)] });
      const peer = provider("peer", [model("alternate", "standard")]);
      for (const cache of ["unknown", "warm", "expired"] as const) {
        const request = {
          role: "lead",
          policy,
          demand: "standard",
          dimensions: { reasoning: "medium" },
          incumbent: {
            providerInstanceId: id("root"),
            model: "owner",
            demand: "standard",
            policy,
            cache,
            inputTokens: 32768,
          },
        } as const;
        for (const percent of [10, 95, 100, 30]) {
          const snapshot = [root(percent), peer];
          const result = route(snapshot, request);
          expect(route(snapshot, request)).toEqual(result);
          expect(selected(result).decision.plan?.ownership).toBe(
            percent === 100 ? "unavailable" : "retained",
          );
        }
        expect(route([root(100)], request).status).toBe("blocked");
      }
    },
  );

  it("retains a warm owner across a routine change without overriding hard eligibility", () => {
    const incumbent = {
      providerInstanceId: id("a"),
      model: "root",
      demand: "deep",
      cache: "warm",
      policy: "balanced",
      inputTokens: 2048,
    } as const;
    const request = {
      role: "lead",
      demand: "light",
      dimensions: { reasoning: "low" },
      incumbent,
    } as const;
    const owners = provider("a", [model("root", "frontier")]);
    const quick = provider("b", [model("fast", "fast")]);
    const result = selected(route([owners, quick], request));
    expect(result.selection.model).toBe("root");
    expect(result.decision.plan?.ownership).toBe("retained");
    expect(result.alternatives.map((a) => a.selection.model)).toEqual(["fast"]);
    for (const [inputTokens, expected] of [
      [2048, "fast"],
      [16384, "root"],
    ] as const) {
      expect(
        selected(
          route([owners, quick], {
            ...request,
            incumbent: { ...incumbent, cache: "expired", inputTokens },
          }),
        ).selection.model,
      ).toBe(expected);
    }
    expect(
      selected(route([owners, quick], { ...request, exclude: { providerInstanceIds: [id("a")] } }))
        .selection.model,
    ).toBe("fast");
  });

  it("avoids a provider handoff only for equally qualified upgrades", () => {
    const request = {
      role: "lead",
      demand: "deep",
      dimensions: { reasoning: "high" },
      incumbent: {
        providerInstanceId: id("current"),
        model: "quick",
        policy: "balanced",
        demand: "light",
        cache: "expired",
        inputTokens: 512,
      },
    } as const;
    const remote = provider("other", [
      model("external", "frontier", {
        isDefault: true,
        autoProfile: { strengths: { reasoning: "high" } },
      }),
    ]);
    const upgrade = (reasoning: "medium" | "high") =>
      selected(
        route(
          [
            remote,
            provider("current", [
              model("quick", "fast"),
              model("local", "frontier", { autoProfile: { strengths: { reasoning } } }),
            ]),
          ],
          request,
        ),
      );
    expect(upgrade("high").selection.model).toBe("local");
    const stronger = upgrade("medium");
    expect(stronger.selection.model).toBe("external");
    expect(stronger.reasons).not.toContain("default_model_tiebreak");
  });

  it("filters missing tools and ranks the largest requested capability gap first", () => {
    const models = [
      model("no-tools", "frontier", {
        autoProfile: { supportsTools: false, strengths: { generation: "high", reasoning: "high" } },
      }),
      model("writer", "frontier", {
        autoProfile: { strengths: { generation: "high", reasoning: "low" } },
      }),
      model("both", "standard", {
        autoProfile: { strengths: { generation: "high", reasoning: "high" } },
      }),
    ];
    const result = selected(
      route([provider("local", models)], {
        role: "lead",
        demand: "deep",
        requiresTools: true,
        dimensions: { generation: "high", reasoning: "high" },
      }),
    );
    expect(result.selection.model).toBe("both");
    expect(result.decision.plan?.estimated).toBe(false);
    expect(result.alternatives.map((a) => a.selection.model)).toEqual(["writer"]);
  });

  it("routes a lead among untiered providers under Balanced instead of blocking", () => {
    const result = selected(
      route([provider("fx", [model("default")]), provider("pi", [model("default")])], {
        role: "lead",
        demand: autoLeadDemandForPolicy("balanced"),
        policy: "balanced",
      }),
    );
    expect(result.selection.instanceId).toBe("fx");
    expect(result.reasons).toContain("unknown_capability");
  });

  it("does not filter a lead by tier", () => {
    const result = selected(
      route([provider("x", [model("m", "fast")])], { role: "lead", demand: "deep" }),
    );
    expect(result.selection.model).toBe("m");
    expect(result.filtered).toEqual([]);
  });

  it("preserves a nearly spent frontier model even for a deep lead", () => {
    const spent = provider("a", [model("opus", "frontier"), model("sonnet", "standard")], {
      windows: [used(92, { modelIds: ["opus"] })],
    });
    const result = selected(route([spent], { role: "lead", demand: "deep", policy: "balanced" }));
    expect(result.selection.model).toBe("sonnet");
    expect(result.reasons).toContain("frontier_preserved");
  });

  it("keeps the frontier minimum for delegated deep work", () => {
    expect(route([provider("x", [model("m", "standard")])], { demand: "deep" }).status).toBe(
      "blocked",
    );
  });

  it("falls back to the project's policy when none is passed", () => {
    const projectId = "p1" as never;
    const result = selected(
      route([claude()], {
        projectId,
        settings: {
          ...DEFAULT_SERVER_SETTINGS,
          projectSettingsOverrides: { p1: { autoModePolicy: "cost_efficient" } } as never,
        },
      }),
    );
    expect(result.decision.policy).toBe("cost_efficient");
    expect(result.selection.model).toBe("sonnet");
  });
});

describe("routeAuto runtime mode", () => {
  const antigravity = () =>
    provider("antigravity", [model("gemini", "frontier", { isDefault: true })], {
      supportedRuntimeModes: ["approval-required", "full-access"],
    });
  const claudeAuto = () =>
    provider("claude", [model("opus", "frontier")], {
      supportedRuntimeModes: ["approval-required", "auto-accept-edits", "auto", "full-access"],
    });

  it("prefers a provider that keeps the run's runtime mode", () => {
    const result = selected(
      route([antigravity(), claudeAuto()], { role: "lead", demand: "deep", runtimeMode: "auto" }),
    );
    expect(result.selection.instanceId).toBe("claude");
    expect(result.reasons).not.toContain("runtime_mode_reduced");
    expect(
      selected(route([antigravity(), claudeAuto()], { role: "lead", demand: "deep" })).selection
        .instanceId,
    ).toBe("antigravity");
  });

  it("still selects a provider that reduces the mode when none keeps it", () => {
    const result = selected(route([antigravity()], { runtimeMode: "auto", demand: "deep" }));
    expect(result.selection.instanceId).toBe("antigravity");
    expect(result.reasons).toContain("runtime_mode_reduced");
  });

  it("filters providers without an explicitly required mode", () => {
    const result = route([antigravity()], {
      runtimeMode: "auto",
      requireRuntimeMode: true,
      demand: "deep",
    });
    expect(result).toMatchObject({
      status: "blocked",
      filtered: [{ reason: "runtime_mode_unsupported" }],
    });
  });
});
