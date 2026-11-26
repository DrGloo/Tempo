import {
  type AutoRouteInput,
  type AutoRouteResult,
  DEFAULT_SERVER_SETTINGS,
  type ModelTier,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerProviderModel,
  type ServerProviderUsageWindow,
} from "@drgloo/contracts";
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

  it("filters an unauthenticated provider and records why", () => {
    const result = selected(
      route([
        provider("codex", [model("gpt", "frontier")], { auth: { status: "unauthenticated" } }),
        provider("claude", [model("sonnet", "standard")]),
      ]),
    ).filtered;
    expect(result).toContainEqual(expect.objectContaining({ reason: "unauthenticated" }));
  });

  it("does not select an unauthenticated top-tier model", () => {
    const result = selected(
      route([
        provider("codex", [model("gpt", "frontier")], { auth: { status: "unauthenticated" } }),
        provider("claude", [model("sonnet", "standard")]),
      ]),
    );
    expect(result.selection.model).toBe("sonnet");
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

  it("filters a provider with no orchestration adapter", () => {
    const result = route([provider("x", [model("m", "standard")])], {
      supportedAdapterDrivers: new Set(),
    });
    expect(result).toMatchObject({ status: "blocked", filtered: [{ reason: "no_adapter" }] });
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

describe("routeAuto headroom", () => {
  const pair = (usedA: number | null) => [
    provider("a", [model("m", "standard")], usedA === null ? {} : { windows: [used(usedA)] }),
    provider("b", [model("m", "standard")], { windows: [used(50)] }),
  ];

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

  it("unused fixture helper stays honest", () => {
    expect(pair(null)).toHaveLength(2);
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
});
