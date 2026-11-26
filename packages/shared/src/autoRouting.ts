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
  DEFAULT_PROVIDER_HEALTH_REFRESH_INTERVAL,
  isProviderAvailable,
  type ModelTier,
  type ProviderInstanceId,
  resolveProjectAutoModePolicy,
  resolveProjectProviderInstanceEnabled,
  type RuntimeMode,
  type ServerProvider,
  type ServerProviderModel,
} from "@drgloo/contracts";
import * as Duration from "effect/Duration";

import {
  applicableUsageWindows,
  exhaustedUsageWindow,
  usageWindowHasReset,
} from "./usageLimits.ts";

/**
 * Usage older than two provider health refreshes may have moved: one missed refresh is routine
 * jitter, two means the figure is no longer current. Servers pass this for the resolved interval.
 */
export function autoRoutingStaleUsageMs(refreshInterval: Duration.Duration): number {
  const millis = Duration.toMillis(refreshInterval);
  return 2 * (millis > 0 ? millis : Duration.toMillis(DEFAULT_PROVIDER_HEALTH_REFRESH_INTERVAL));
}

const AUTO_ROUTING_STALE_USAGE_MS = autoRoutingStaleUsageMs(
  DEFAULT_PROVIDER_HEALTH_REFRESH_INTERVAL,
);

// Below this much remaining room a frontier model is kept for deep work: roughly one more heavy task.
const AUTO_ROUTING_FRONTIER_SCARCITY_HEADROOM = 15;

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

const AUTO_ROUTING_POLICY_WEIGHTS: Readonly<Record<AutoModePolicy, PolicyWeights>> = {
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
  // A lead's demand is a preference: blocking the user's whole thread on tier would be worse than a weaker model.
  if (role === "lead") return "any";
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

interface Headroom {
  readonly state: "known" | "stale" | "unknown";
  readonly percent?: number;
}

function deriveAutoRouteHeadroom(
  provider: ServerProvider,
  model: string,
  now: number,
  staleAfterMs: number = AUTO_ROUTING_STALE_USAGE_MS,
): Headroom {
  const limits = provider.usageLimits;
  // A failed probe keeps its last windows and live turns update them, so only `unsupported` is blind.
  if (!limits || limits.unavailable?.reason === "unsupported") return { state: "unknown" };
  const { windows, exhaustedWhen } = applicableUsageWindows(provider, model);
  if (windows.length === 0) return { state: "unknown" };
  const remaining = windows.map((window) =>
    usageWindowHasReset(window, now) ? 100 : Math.max(0, Math.min(100, 100 - window.usedPercent)),
  );
  const percent = exhaustedWhen === "all" ? Math.max(...remaining) : Math.min(...remaining);
  const checkedAt = Date.parse(limits.checkedAt);
  const stale = Number.isFinite(checkedAt) && now - checkedAt > staleAfterMs;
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

const keepsRuntimeMode = (provider: ServerProvider, mode: RuntimeMode | undefined) =>
  mode === undefined ||
  provider.supportedRuntimeModes === undefined ||
  provider.supportedRuntimeModes.length === 0 ||
  provider.supportedRuntimeModes.includes(mode);

/** Reasons that mean the user can reach the provider; only these count as connected. */
const CONNECTION_FILTERS: ReadonlySet<AutoRoutingFilterReason> = new Set([
  "disabled",
  "not_installed",
  "unauthenticated",
]);
const USER_EXCLUSION_FILTERS: ReadonlySet<AutoRoutingFilterReason> = new Set([
  "project_disabled",
  "excluded",
]);

function providerFilterReason(
  provider: ServerProvider,
  input: AutoRouteInput,
): AutoRoutingFilterReason | null {
  if (!provider.enabled || provider.status === "disabled") return "disabled";
  if (!provider.installed) return "not_installed";
  if (provider.auth.status === "unauthenticated") return "unauthenticated";
  // The user's own exclusions come before health so a blocked result says what they can change.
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
  if (provider.status === "error") return "error";
  if (!isProviderAvailable(provider)) return "unavailable";
  if (provider.compatibilityAdvisory?.status === "broken") return "incompatible_version";
  if (
    input.supportedAdapterInstanceIds &&
    !input.supportedAdapterInstanceIds.has(provider.instanceId)
  ) {
    return "no_adapter";
  }
  if (input.interactionMode === "plan" && provider.showInteractionModeToggle === false) {
    return "interaction_mode_unsupported";
  }
  if (input.requireRuntimeMode === true && !keepsRuntimeMode(provider, input.runtimeMode)) {
    return "runtime_mode_unsupported";
  }
  return null;
}

export function routeAuto(input: AutoRouteInput): AutoRouteResult {
  const policy = input.policy ?? resolveProjectAutoModePolicy(input.settings, input.projectId);
  const { role, demand, now } = input;
  const staleAfterMs = input.staleAfterMs ?? AUTO_ROUTING_STALE_USAGE_MS;
  const weights = AUTO_ROUTING_POLICY_WEIGHTS[policy];
  const minimum = minimumTier(role, demand);
  const filtered: AutoRouteFilteredCandidate[] = [];
  let considered = 0;
  let connected = 0;
  let excludedByUser = 0;
  const preTier: Array<{ provider: ServerProvider; model: ServerProviderModel; order: number }> =
    [];
  const belowTier: Array<{ provider: ServerProvider; model: ServerProviderModel }> = [];
  let order = 0;

  for (const provider of input.providers) {
    const reason = providerFilterReason(provider, input);
    if (reason === null || !CONNECTION_FILTERS.has(reason)) connected += 1;
    if (reason !== null && USER_EXCLUSION_FILTERS.has(reason)) excludedByUser += 1;
    if (reason) {
      considered += 1;
      filtered.push({
        providerInstanceId: provider.instanceId,
        driver: provider.driver,
        reason,
      });
      continue;
    }
    if (provider.models.length === 0) {
      considered += 1;
      filtered.push({
        providerInstanceId: provider.instanceId,
        driver: provider.driver,
        reason: "no_models",
      });
      continue;
    }
    const hiddenModels =
      input.settings.providerModelPreferences?.[provider.instanceId]?.hiddenModels ?? [];
    for (const model of provider.models) {
      considered += 1;
      const base = {
        providerInstanceId: provider.instanceId,
        driver: provider.driver,
        model: model.slug,
      };
      if (model.isLegacy) {
        filtered.push({ ...base, reason: "legacy" });
      } else if (!model.isCustom && hiddenModels.includes(model.slug)) {
        // The picker hides it; an explicit target can still name it.
        filtered.push({ ...base, reason: "hidden" });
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
    if (connected === 0) return blocked("no_connected_providers");
    if (excludedByUser === connected) return blocked("all_providers_excluded");
    return blocked(belowTier.length > 0 ? "no_model_meets_tier" : "no_qualifying_candidates");
  }

  // Independent review: the same model on a second account is not independent, so match by driver.
  const author = input.exclude?.authorModel;
  if (role === "review" && author) {
    const authorDriver = input.providers.find(
      (provider) => provider.instanceId === author.providerInstanceId,
    )?.driver;
    const isAuthor = (entry: { provider: ServerProvider; model: ServerProviderModel }) =>
      authorDriver === undefined
        ? sameModel(entry, author)
        : entry.provider.driver === authorDriver && entry.model.slug === author.model;
    const others = pool.filter((entry) => !isAuthor(entry));
    if (others.length > 0 && others.length < pool.length) {
      for (const entry of pool) {
        if (isAuthor(entry)) {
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

  // Runtime mode is a preference over the filter, not a score term: losing a mode is never traded for fit.
  const keepingMode = pool.filter((entry) => keepsRuntimeMode(entry.provider, input.runtimeMode));
  if (keepingMode.length > 0) pool = keepingMode;

  const candidates: Candidate[] = pool.map((entry) => {
    const headroom = deriveAutoRouteHeadroom(entry.provider, entry.model.slug, now, staleAfterMs);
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
  // A lead's demand is only a preference, so the lead never counts as deep work here.
  const isScarceFrontier = (candidate: Candidate) =>
    candidate.tier === "frontier" &&
    candidate.headroom.state !== "unknown" &&
    (candidate.headroom.percent ?? 100) < AUTO_ROUTING_FRONTIER_SCARCITY_HEADROOM;
  let eligible = candidates;
  let preserved = false;
  if (demand !== "deep" || role === "lead") {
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
  if (!keepsRuntimeMode(best.provider, input.runtimeMode)) reasons.add("runtime_mode_reduced");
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
