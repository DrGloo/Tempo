import {
  DEFAULT_SERVER_SETTINGS,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerProviderModel,
  type ServerSettings,
} from "@drgloo/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  autoRoutingBlockedResult,
  describeRoutingDecision,
  isThreadInAuto,
  previewAutoLeadRoute,
  primaryRoutingReason,
} from "./autoMode.ts";

const now = Date.parse("2026-09-03T12:00:00.000Z");
const fresh = "2026-09-03T11:58:00.000Z";

function model(slug: string, tier: ServerProviderModel["tier"]): ServerProviderModel {
  return { slug, name: slug, isCustom: false, capabilities: null, ...(tier ? { tier } : {}) };
}

function provider(name: string, models: ServerProviderModel[]): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(name),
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
  } as ServerProvider;
}

function settingsFor(
  providers: ReadonlyArray<ServerProvider>,
  extra: Partial<ServerSettings> = {},
) {
  return {
    ...DEFAULT_SERVER_SETTINGS,
    ...extra,
    providerInstances: Object.fromEntries(
      providers.map((entry) => [entry.instanceId, { driver: entry.driver, enabled: true }]),
    ),
  } as ServerSettings;
}

describe("isThreadInAuto", () => {
  it("is true only for an Auto routing flag", () => {
    expect(isThreadInAuto({ modelRouting: { mode: "auto" } })).toBe(true);
    expect(isThreadInAuto({ modelRouting: null })).toBe(false);
    expect(isThreadInAuto({})).toBe(false);
    expect(isThreadInAuto(null)).toBe(false);
  });
});

describe("previewAutoLeadRoute", () => {
  const providers = [
    provider("claude", [model("opus", "frontier"), model("sonnet", "standard")]),
    provider("codex", [model("gpt-mini", "fast")]),
  ];

  it("picks a frontier lead under Balanced", () => {
    const result = previewAutoLeadRoute({
      providers,
      settings: settingsFor(providers),
      projectId: null,
      now,
    });
    expect(result.status).toBe("selected");
    if (result.status !== "selected") return;
    expect(result.selection.model).toBe("opus");
    expect(result.decision.role).toBe("lead");
    expect(result.decision.demand).toBe("deep");
  });

  it("follows the project policy override", () => {
    const projectId = ProjectId.make("project-1");
    const settings = settingsFor(providers, {
      projectSettingsOverrides: { [projectId]: { autoModePolicy: "speed" } },
    });
    const result = previewAutoLeadRoute({ providers, settings, projectId, now });
    expect(result.status).toBe("selected");
    if (result.status !== "selected") return;
    expect(result.decision.policy).toBe("speed");
    expect(result.decision.demand).toBe("standard");
  });

  it("returns the same result for the same snapshots without routing again", () => {
    const settings = settingsFor(providers);
    const first = previewAutoLeadRoute({ providers, settings, projectId: null, now });
    expect(previewAutoLeadRoute({ providers, settings, projectId: null, now })).toBe(first);
    const refreshed = [...providers];
    expect(previewAutoLeadRoute({ providers: refreshed, settings, projectId: null, now })).not.toBe(
      first,
    );
  });

  it("routes by the draft's modes and caches per mode", () => {
    const planless = { ...providers[0]!, showInteractionModeToggle: false };
    const planning = provider("codex", [model("gpt", "frontier")]);
    const both = [planless, planning];
    const settings = settingsFor(both);
    const plain = previewAutoLeadRoute({ providers: both, settings, projectId: null, now });
    const plan = previewAutoLeadRoute({
      providers: both,
      settings,
      projectId: null,
      interactionMode: "plan",
      now,
    });
    expect(plain.status === "selected" && plain.selection.instanceId).toBe("claude");
    expect(plan.status === "selected" && plan.selection.instanceId).toBe("codex");
  });

  it("previews a lead on an untiered provider instead of blocking", () => {
    const untiered = [provider("fx", [model("default", undefined)])];
    const result = previewAutoLeadRoute({
      providers: untiered,
      settings: settingsFor(untiered),
      projectId: null,
      now,
    });
    expect(result.status).toBe("selected");
  });

  it("is blocked when no provider can run", () => {
    const result = previewAutoLeadRoute({
      providers: [],
      settings: settingsFor([]),
      projectId: null,
      now,
    });
    expect(result.status).toBe("blocked");
  });
});

describe("primaryRoutingReason", () => {
  it("prefers a reroute, then the reason that changed the outcome", () => {
    expect(
      primaryRoutingReason({
        reasons: ["tier_match"],
        reroutedFrom: { providerInstanceId: ProviderInstanceId.make("claude"), model: "opus" },
      }),
    ).toBe("rerouted");
    expect(
      primaryRoutingReason({ reasons: ["usage_headroom", "tier_match", "review_independence"] }),
    ).toBe("review_independence");
    expect(primaryRoutingReason({ reasons: [] })).toBeNull();
  });
});

describe("autoRoutingBlockedResult", () => {
  const blocked = {
    status: "blocked" as const,
    policy: "balanced" as const,
    role: "lead" as const,
    demand: "deep" as const,
    reasons: ["no_qualifying_candidates" as const],
    consideredCount: 1,
    filteredCount: 1,
    filtered: [],
  };

  const auto = { modelRouting: { mode: "auto" as const } };

  it("reads the blocked result off a failed run only", () => {
    expect(autoRoutingBlockedResult({ status: "failed", routingBlocked: blocked }, auto)).toBe(
      blocked,
    );
    expect(
      autoRoutingBlockedResult({ status: "running", routingBlocked: blocked }, auto),
    ).toBeNull();
    expect(autoRoutingBlockedResult({ status: "failed" }, auto)).toBeNull();
  });

  it("reports nothing once the thread left Auto", () => {
    expect(
      autoRoutingBlockedResult(
        { status: "failed", routingBlocked: blocked },
        { modelRouting: null },
      ),
    ).toBeNull();
  });
});

describe("describeRoutingDecision", () => {
  const decision = {
    policy: "balanced" as const,
    role: "review" as const,
    demand: "standard" as const,
    reasons: ["tier_match" as const, "review_independence" as const],
    consideredCount: 4,
    filteredCount: 1,
  };
  const name = (instanceId: string) => (instanceId === "claude" ? "Claude" : instanceId);

  it("names the role and the reason that decided the model", () => {
    expect(describeRoutingDecision(decision, name)).toEqual({
      role: "Review",
      reason: "Reviewing with a different model than the author",
    });
  });

  it("says which provider a rerouted agent moved from", () => {
    expect(
      describeRoutingDecision(
        {
          ...decision,
          reroutedFrom: { providerInstanceId: ProviderInstanceId.make("claude"), model: "opus" },
        },
        name,
      ),
    ).toEqual({ role: "Review", reason: "Moved from Claude opus" });
  });

  it.each([
    ["usage_limit", "Moved from Claude opus after a usage limit"],
    ["provider_unavailable", "Moved from Claude opus while it was unavailable"],
  ] as const)("says why a rerouted agent moved: %s", (reason, expected) => {
    expect(
      describeRoutingDecision(
        {
          ...decision,
          reroutedFrom: {
            providerInstanceId: ProviderInstanceId.make("claude"),
            model: "opus",
            reason,
          },
        },
        name,
      ).reason,
    ).toBe(expected);
  });
});
