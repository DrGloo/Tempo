import {
  type AutoModePolicy,
  type AutoRouteAlternative,
  type AutoRouteFilteredCandidate,
  type AutoRouteInput,
  type AutoRouteResult,
  type AutoRoutingDemand,
  type AutoRoutingFilterReason,
  type AutoRoutingReasonCode,
  type AutoRoutingRole,
  DEFAULT_AUTO_MODE_POLICY,
  isProviderAvailable,
  type ModelTier,
  type ProviderInstanceId,
  resolveProjectProviderInstanceEnabled,
  type ServerProvider,
  type ServerProviderModel,
  type ServerProviderUsageWindow,
} from "@drgloo/contracts";

import { exhaustedUsageWindow } from "./usageLimits.ts";

const MINUTE = 60_000;

// Providers refresh usage about every 5 minutes; two missed refreshes means the figure may have moved.
export const AUTO_ROUTING_STALE_USAGE_MS = 10 * MINUTE;

// Below this much remaining room a frontier model is kept for deep work: roughly one more heavy task.
export const AUTO_ROUTING_FRONTIER_SCARCITY_HEADROOM = 15;

// Unknown usage sits mid-scale: better than nearly exhausted (<50), worse than clear room (>50), never unlimited.
const UNKNOWN_HEADROOM_SCORE = 0.5;

// Tier fit per demand, 1 = ideal. Unknown is always below the matching known tier.
const TIER_FIT: Readonly<
  Record<AutoRoutingDemand, Readonly<Record<ModelTier | "unknown", number>>>
> = {
  deep: { frontier: 1, standard: 0.4, fast: 0.1, unknown: 0.1 }, // deep wants frontier; others are filtered anyway
  standard: { frontier: 0.7, standard: 1, fast: 0.5, unknown: 0.4 }, // frontier works but overspends; unknown unproven
  light: { frontier: 0.5, standard: 0.8, fast: 1, unknown: 0.4 }, // light work belongs on cheap fast models
};

// Policy-independent ordering of tiers, used for the policy's quality/cost lean.
const TIER_RANK: Readonly<Record<ModelTier | "unknown", number>> = {
  frontier: 1,
  standard: 0.5,
  fast: 0,
  unknown: 0,
};

interface PolicyWeights {
  /** Weight of tier fit for the demand. */
  readonly fit: number;
  /** Weight of remaining usage headroom. */
  readonly headroom: number;
  /** Weight of staying on the parent's provider instance. */
  readonly continuity: number;
  /** Signed lean toward higher tiers (positive) or cheaper tiers (negative). */
  readonly tierLean: number;
}

export const AUTO_ROUTING_POLICY_WEIGHTS: Readonly<Record<AutoModePolicy, PolicyWeights>> = {
  // Fit and headroom dominate; continuity is a gentle nudge that avoids needless provider hopping.
  balanced: { fit: 50, headroom: 35, continuity: 15, tierLean: 0 },
  // Capability first: a strong lean toward frontier even for standard work.
  quality: { fit: 40, headroom: 20, continuity: 10, tierLean: 40 },
  // Prefer fast tiers and models with room so work is not queued behind slow ones.
  speed: { fit: 40, headroom: 30, continuity: 10, tierLean: -20 },
  // Prefer cheaper tiers and spare quota; mild lean so deep demand still fits frontier.
  cost_efficient: { fit: 40, headroom: 40, continuity: 10, tierLean: -30 },
};

/** Default demand for a lead thread under a policy. Policies change this default, never the filter. */
export function autoLeadDemandForPolicy(
  policy: AutoModePolicy | undefined = DEFAULT_AUTO_MODE_POLICY,
): AutoRoutingDemand {
  return policy === "speed" || policy === "cost_efficient" ? "standard" : "deep";
}

function minimumTier(role: AutoRoutingRole, demand: AutoRoutingDemand): ModelTier | "any" {
  if (demand === "deep") return "frontier";
  // A review of non-trivial work needs at least a standard model even for light demand.
  if (demand === "standard" || role === "review") return "standard";
  return "any";
}

function meetsTier(tier: ModelTier | undefined, minimum: ModelTier | "any"): boolean {
  if (minimum === "any") return true;
  if (minimum === "frontier") return tier === "frontier";
  // Unknown tier is eligible for standard work, never for deep.
  return tier === undefined || tier === "standard" || tier === "frontier";
}

function windowApplies(
  provider: ServerProvider,
  window: ServerProviderUsageWindow,
  model: string,
): boolean {
  if (window.modelIds !== undefined && !window.modelIds.includes(model)) return false;
  if (window.providerIds !== undefined && !window.providerIds.includes(model.split("/")[0] ?? "")) {
    return false;
  }
  const windows = provider.usageLimits?.windows ?? [];
  switch (provider.driver) {
    case "cursor": {
      const isAutoModel = /^(auto|default|grok|composer)/.test(model);
      if (window.id === "autoPercentUsed") return isAutoModel;
      return true;
    }
    case "antigravity": {
      const family = model.match(/^(gemini|claude|gpt)-/)?.[1];
      const pool = window.id.match(/^(gemini|claude|gpt|3p)-/)?.[1];
      return (
        pool === undefined ||
        family === undefined ||
        pool === family ||
        (pool === "3p" && (family === "claude" || family === "gpt"))
      );
    }
    case "codex": {
      const hasPlanWindows = windows.some((w) => w.id === "primary" || w.id === "secondary");
      return window.id !== "individual" || !hasPlanWindows;
    }
    case "opencode":
      return !window.id.startsWith("go_") || model.startsWith("opencode-go/");
    default:
      return true;
  }
}

interface Headroom {
  readonly state: "known" | "stale" | "unknown";
  readonly percent?: number;
}

export function deriveAutoRouteHeadroom(
  provider: ServerProvider,
  model: string,
  now: number,
): Headroom {
  const limits = provider.usageLimits;
  if (!limits || limits.unavailable) return { state: "unknown" };
  const used = limits.windows
    .filter((window) => windowApplies(provider, window, model))
    .filter((window) => window.usedPercent !== undefined && window.usedPercent !== null)
    .filter((window) => {
      const resetsAt = window.resetsAt ? Date.parse(window.resetsAt) : Number.NaN;
      // A window whose reset time has passed has refilled.
      return !(Number.isFinite(resetsAt) && resetsAt <= now);
    })
    .map((window) => window.usedPercent ?? 0);
  const checkedAt = Date.parse(limits.checkedAt);
  const stale = Number.isFinite(checkedAt) && now - checkedAt > AUTO_ROUTING_STALE_USAGE_MS;
  if (used.length === 0) {
    // Windows exist but all have reset: full room, still honoring staleness.
    const hasReportedWindows = limits.windows.some(
      (window) =>
        windowApplies(provider, window, model) &&
        window.usedPercent !== undefined &&
        window.usedPercent !== null,
    );
    if (!hasReportedWindows) return { state: "unknown" };
    return { state: stale ? "stale" : "known", percent: 100 };
  }
  const percent = Math.max(0, Math.min(100, 100 - Math.max(...used)));
  return { state: stale ? "stale" : "known", percent };
}

interface Candidate {
  readonly provider: ServerProvider;
  readonly model: ServerProviderModel;
  readonly order: number;
  readonly headroom: Headroom;
  readonly tier: ModelTier | undefined;
  readonly score: number;
}

const sameModel = (
  candidate: { provider: ServerProvider; model: ServerProviderModel },
  ref: { providerInstanceId: ProviderInstanceId; model: string },
) => candidate.provider.instanceId === ref.providerInstanceId && candidate.model.slug === ref.model;

function providerFilterReason(
  provider: ServerProvider,
  input: AutoRouteInput,
): AutoRoutingFilterReason | null {
  if (!provider.enabled || provider.status === "disabled") return "disabled";
  if (!provider.installed) return "not_installed";
  if (provider.auth.status === "unauthenticated") return "unauthenticated";
  if (provider.status === "error") return "error";
  if (!isProviderAvailable(provider)) return "unavailable";
  if (input.supportedAdapterDrivers && !input.supportedAdapterDrivers.has(provider.driver)) {
    return "no_adapter";
  }
  if (
    !resolveProjectProviderInstanceEnabled(input.settings, input.projectId, provider.instanceId)
  ) {
    return "project_disabled";
  }
  if (
    input.settings.autoMode.excludedProviderInstanceIds.includes(provider.instanceId) ||
    input.exclude?.providerInstanceIds?.includes(provider.instanceId)
  ) {
    return "excluded";
  }
  return null;
}

export function routeAuto(input: AutoRouteInput): AutoRouteResult {
  const policy = input.policy ?? input.settings.autoMode.policy ?? DEFAULT_AUTO_MODE_POLICY;
  const { role, demand, now } = input;
  const weights = AUTO_ROUTING_POLICY_WEIGHTS[policy];
  const minimum = minimumTier(role, demand);
  const filtered: AutoRouteFilteredCandidate[] = [];
  let considered = 0;
  let providersPassed = 0;
  const preTier: Array<{ provider: ServerProvider; model: ServerProviderModel; order: number }> =
    [];
  const belowTier: Array<{ provider: ServerProvider; model: ServerProviderModel }> = [];
  let order = 0;

  for (const provider of input.providers) {
    const reason = providerFilterReason(provider, input);
    if (reason) {
      considered += 1;
      filtered.push({
        providerInstanceId: provider.instanceId,
        driver: provider.driver,
        reason,
      });
      continue;
    }
    providersPassed += 1;
    for (const model of provider.models) {
      considered += 1;
      const base = {
        providerInstanceId: provider.instanceId,
        driver: provider.driver,
        model: model.slug,
      };
      if (model.isLegacy) {
        filtered.push({ ...base, reason: "legacy" });
      } else if (
        input.exclude?.models?.some((ref) => sameModel({ provider, model }, ref)) === true
      ) {
        filtered.push({ ...base, reason: "excluded" });
      } else if (exhaustedUsageWindow(provider, now, model.slug)) {
        filtered.push({ ...base, reason: "exhausted" });
      } else if (!meetsTier(model.tier, minimum)) {
        filtered.push({ ...base, reason: "below_required_tier" });
        belowTier.push({ provider, model });
      } else {
        preTier.push({ provider, model, order: order++ });
      }
    }
  }

  const blocked = (code: AutoRoutingReasonCode): AutoRouteResult => ({
    status: "blocked",
    policy,
    role,
    demand,
    reasons: [code],
    consideredCount: considered,
    filteredCount: filtered.length,
    filtered,
  });

  let pool = preTier;
  const reasons = new Set<AutoRoutingReasonCode>();

  if (pool.length === 0) {
    if (providersPassed === 0) return blocked("no_connected_providers");
    return blocked(belowTier.length > 0 ? "no_model_meets_tier" : "no_qualifying_candidates");
  }

  // Independent review: exclude the author's model when anyone else qualifies.
  const author = input.exclude?.authorModel;
  if (role === "review" && author) {
    const others = pool.filter((entry) => !sameModel(entry, author));
    if (others.length > 0 && others.length < pool.length) {
      for (const entry of pool) {
        if (sameModel(entry, author)) {
          filtered.push({
            providerInstanceId: entry.provider.instanceId,
            driver: entry.provider.driver,
            model: entry.model.slug,
            reason: "author_excluded",
          });
        }
      }
      pool = others;
      reasons.add("review_independence");
    } else if (others.length === 0) {
      reasons.add("no_independent_model");
    }
  }

  const candidates: Candidate[] = pool.map((entry) => {
    const headroom = deriveAutoRouteHeadroom(entry.provider, entry.model.slug, now);
    const key = entry.model.tier ?? "unknown";
    const headroomScore =
      headroom.state === "unknown" ? UNKNOWN_HEADROOM_SCORE : (headroom.percent ?? 0) / 100;
    const continuity = input.parentProviderInstanceId === entry.provider.instanceId ? 1 : 0;
    const score =
      weights.fit * TIER_FIT[demand][key] +
      weights.headroom * headroomScore +
      weights.continuity * continuity +
      weights.tierLean * TIER_RANK[key];
    return { ...entry, headroom, tier: entry.model.tier, score };
  });

  // Frontier scarcity: keep nearly spent frontier models for deep work when anything else qualifies.
  const isScarceFrontier = (candidate: Candidate) =>
    candidate.tier === "frontier" &&
    candidate.headroom.state !== "unknown" &&
    (candidate.headroom.percent ?? 100) < AUTO_ROUTING_FRONTIER_SCARCITY_HEADROOM;
  let eligible = candidates;
  let preserved = false;
  if (demand !== "deep") {
    const others = candidates.filter((candidate) => !isScarceFrontier(candidate));
    if (others.length > 0 && others.length < candidates.length) {
      eligible = others;
      preserved = true;
    }
  }

  const ranked = [...eligible].sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.model.isDefault === true) - Number(a.model.isDefault === true) ||
      a.order - b.order,
  );
  const best = ranked[0]!;
  const runnerUp = ranked[1];

  if (best.tier !== undefined && TIER_FIT[demand][best.tier] === 1) reasons.add("tier_match");
  if (best.tier === undefined) reasons.add("unknown_capability");
  if (best.headroom.state === "known") reasons.add("usage_headroom");
  if (best.headroom.state === "stale") reasons.add("stale_usage");
  if (best.headroom.state === "unknown") reasons.add("unknown_usage");
  if (input.parentProviderInstanceId === best.provider.instanceId) {
    reasons.add("same_provider_as_parent");
  }
  if (preserved) reasons.add("frontier_preserved");
  if (
    runnerUp &&
    runnerUp.score === best.score &&
    best.model.isDefault === true &&
    runnerUp.model.isDefault !== true
  ) {
    reasons.add("default_model_tiebreak");
  }

  const reasonList = [...reasons];
  const selection = { instanceId: best.provider.instanceId, model: best.model.slug };
  const alternatives: AutoRouteAlternative[] = ranked.slice(1).map((candidate) => ({
    selection: { instanceId: candidate.provider.instanceId, model: candidate.model.slug },
    ...(candidate.tier ? { tier: candidate.tier } : {}),
    headroomState: candidate.headroom.state,
    ...(candidate.headroom.percent !== undefined
      ? { headroomPercent: candidate.headroom.percent }
      : {}),
    score: candidate.score,
  }));

  return {
    status: "selected",
    selection,
    decision: {
      policy,
      role,
      demand,
      reasons: reasonList,
      consideredCount: considered,
      filteredCount: filtered.length,
    },
    ...(best.tier ? { tier: best.tier } : {}),
    headroomState: best.headroom.state,
    ...(best.headroom.percent !== undefined ? { headroomPercent: best.headroom.percent } : {}),
    reasons: reasonList,
    consideredCount: considered,
    filteredCount: filtered.length,
    filtered,
    alternatives,
  };
}
