import {
  type AutoModeModelTier,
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
  type ModelSelection,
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

// Below this much remaining room a model has roughly one more heavy task left in it.
const AUTO_ROUTING_SCARCITY_HEADROOM = 15;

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

/** Unknown or elliptical prompts keep the previous demand so a follow-up doesn't churn sessions. */
export function autoPromptDemand(
  text: string,
  hasAttachments = false,
): AutoRoutingDemand | undefined {
  const prompt = text.trim();
  if (prompt.startsWith("/")) return undefined;
  if (!prompt) return hasAttachments ? "standard" : undefined;
  if (
    !hasAttachments &&
    prompt.length < 180 &&
    /^(?:what (?:is|does)|where (?:is|are)|who (?:is|wrote)|how many)\b/i.test(prompt) &&
    !/\b(?:and|then|implement|fix|investigate|debug)\b/i.test(prompt)
  )
    return "light";
  if (
    prompt.length > 4000 ||
    /\b(?:architecture|redesign|migration|migrate|race condition|deadlock|data loss|authentication|authorization|security|concurrency|production incident|distributed|root cause|cross[- ]platform|end[- ]to[- ]end|multi[- ](?:service|package)|deep(?:ly)? (?:review|investigate|analy[sz]e))\b/i.test(
      prompt,
    )
  )
    return "deep";
  if (
    hasAttachments ||
    prompt.length > 400 ||
    /\b(?:implement|build|create|debug|refactor|investigate|integrate|review|diagnose|optimi[sz]e|benchmark|design|add tests?)\b/i.test(
      prompt,
    )
  )
    return "standard";
  if (
    /^(?:hi|hey|hello|thanks|thank you)[.!?]*$/i.test(prompt) ||
    /\b(?:typos?|spelling|rename|summari[sz]e|translate|rephrase|formatting|one[- ]liner|list (?:the )?files)\b/i.test(
      prompt,
    )
  )
    return "light";
  if (/\b(?:fix|update|change|add|write|explain|check|remove|replace)\b/i.test(prompt))
    return "standard";
  return undefined;
}

const effortChoices = {
  light: ["low", "minimal", "medium"],
  standard: ["medium", "normal", "high", "low"],
  deep: ["high", "xhigh", "max", "medium"],
};

function selectionFor(candidate: Candidate, demand: AutoRoutingDemand): ModelSelection {
  const selection = { instanceId: candidate.provider.instanceId, model: candidate.model.slug };
  const controls = candidate.model.capabilities?.optionDescriptors ?? [];
  const effort =
    controls.find((option) => option.role === "reasoning") ??
    controls.find(
      (option) =>
        option.role === undefined &&
        /^(?:reasoning_?effort|effort|reasoning|thinking_level|thought_level|variant)$/i.test(
          option.id,
        ),
    );
  if (effort?.type !== "select") return selection;
  for (const level of effortChoices[demand]) {
    const choice = effort.options.find((option) => option.id.toLowerCase() === level);
    if (choice) return { ...selection, options: [{ id: effort.id, value: choice.id }] };
  }
  return selection;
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

interface QualifyingModel {
  readonly provider: ServerProvider;
  readonly model: ServerProviderModel;
  readonly order: number;
}

interface Candidate extends QualifyingModel {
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

/** Reasons that mean the user has not connected the provider; every other provider counts as connected. */
const NOT_CONNECTED_FILTERS: ReadonlySet<AutoRoutingFilterReason> = new Set([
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
  if (provider.models.length === 0) return "no_models";
  return null;
}

/** Fills in the tiers the user gave models that report none. A reported tier always wins. */
export function withAutoModelTiers(
  providers: ReadonlyArray<ServerProvider>,
  modelTiers: ReadonlyArray<AutoModeModelTier>,
): ReadonlyArray<ServerProvider> {
  if (modelTiers.length === 0) return providers;
  return providers.map((provider) => {
    const ratings = modelTiers.filter((entry) => entry.providerInstanceId === provider.instanceId);
    if (ratings.length === 0) return provider;
    return {
      ...provider,
      models: provider.models.map((model) => {
        const tier =
          model.tier === undefined
            ? ratings.find((entry) => entry.model === model.slug)?.tier
            : undefined;
        return tier === undefined ? model : { ...model, tier };
      }),
    };
  });
}

function modelFilterReason(
  provider: ServerProvider,
  model: ServerProviderModel,
  input: AutoRouteInput,
  minimum: ModelTier | "any",
): AutoRoutingFilterReason | null {
  if (model.isLegacy) return "legacy";
  const hiddenModels =
    input.settings.providerModelPreferences?.[provider.instanceId]?.hiddenModels ?? [];
  // The picker hides it; an explicit target can still name it.
  if (!model.isCustom && hiddenModels.includes(model.slug)) return "hidden";
  if (input.exclude?.models?.some((ref) => sameModel({ provider, model }, ref)) === true) {
    return "excluded";
  }
  if (exhaustedUsageWindow(provider, input.now, model.slug)) return "exhausted";
  if (!meetsTier(model.tier, minimum)) return "below_required_tier";
  return null;
}

interface CandidateScan {
  readonly qualifying: ReadonlyArray<QualifyingModel>;
  readonly filtered: AutoRouteFilteredCandidate[];
  readonly consideredCount: number;
  readonly connectedProviderCount: number;
  readonly userExcludedProviderCount: number;
  readonly anyBelowTier: boolean;
}

function scanCandidates(input: AutoRouteInput, minimum: ModelTier | "any"): CandidateScan {
  const qualifying: QualifyingModel[] = [];
  const filtered: AutoRouteFilteredCandidate[] = [];
  let consideredCount = 0;
  let connectedProviderCount = 0;
  let userExcludedProviderCount = 0;
  let anyBelowTier = false;

  for (const provider of withAutoModelTiers(input.providers, input.settings.autoMode.modelTiers)) {
    const providerReason = providerFilterReason(provider, input);
    if (providerReason === null || !NOT_CONNECTED_FILTERS.has(providerReason)) {
      connectedProviderCount += 1;
    }
    if (providerReason !== null && USER_EXCLUSION_FILTERS.has(providerReason)) {
      userExcludedProviderCount += 1;
    }
    if (providerReason !== null) {
      consideredCount += 1;
      filtered.push({
        providerInstanceId: provider.instanceId,
        driver: provider.driver,
        reason: providerReason,
      });
      continue;
    }
    for (const model of provider.models) {
      consideredCount += 1;
      const reason = modelFilterReason(provider, model, input, minimum);
      if (reason === null) {
        qualifying.push({ provider, model, order: qualifying.length });
        continue;
      }
      filtered.push({
        providerInstanceId: provider.instanceId,
        driver: provider.driver,
        model: model.slug,
        reason,
      });
      if (reason === "below_required_tier") anyBelowTier = true;
    }
  }

  return {
    qualifying,
    filtered,
    consideredCount,
    connectedProviderCount,
    userExcludedProviderCount,
    anyBelowTier,
  };
}

function blockedReason(scan: CandidateScan): AutoRoutingReasonCode {
  if (scan.connectedProviderCount === 0) return "no_connected_providers";
  if (scan.userExcludedProviderCount === scan.connectedProviderCount) {
    return "all_providers_excluded";
  }
  return scan.anyBelowTier ? "no_model_meets_tier" : "no_qualifying_candidates";
}

interface ReviewIndependence {
  readonly pool: ReadonlyArray<QualifyingModel>;
  readonly authorEntries: ReadonlyArray<QualifyingModel>;
  readonly reason?: AutoRoutingReasonCode;
}

/** Independent review: the same model on a second account is not independent, so match by driver. */
function applyReviewIndependence(
  pool: ReadonlyArray<QualifyingModel>,
  input: AutoRouteInput,
): ReviewIndependence {
  const author = input.exclude?.authorModel;
  if (input.role !== "review" || !author) return { pool, authorEntries: [] };
  const authorDriver = input.providers.find(
    (provider) => provider.instanceId === author.providerInstanceId,
  )?.driver;
  const isAuthor = (entry: QualifyingModel) =>
    authorDriver === undefined
      ? sameModel(entry, author)
      : entry.provider.driver === authorDriver && entry.model.slug === author.model;
  const others = pool.filter((entry) => !isAuthor(entry));
  if (others.length === 0) return { pool, authorEntries: [], reason: "no_independent_model" };
  if (others.length === pool.length) return { pool, authorEntries: [] };
  return { pool: others, authorEntries: pool.filter(isAuthor), reason: "review_independence" };
}

function scoreCandidate(
  entry: QualifyingModel,
  input: AutoRouteInput,
  weights: PolicyWeights,
  staleAfterMs: number,
): Candidate {
  const headroom = deriveAutoRouteHeadroom(
    entry.provider,
    entry.model.slug,
    input.now,
    staleAfterMs,
  );
  const tierKey = entry.model.tier ?? "unknown";
  const headroomScore =
    headroom.state === "unknown" ? UNKNOWN_HEADROOM_SCORE : (headroom.percent ?? 0) / 100;
  const continuity = input.parentProviderInstanceId === entry.provider.instanceId ? 1 : 0;
  const score =
    weights.fit * TIER_FIT[input.demand][tierKey] +
    weights.headroom * headroomScore +
    weights.continuity * continuity +
    weights.tierLean * TIER_RANK[tierKey];
  return { ...entry, headroom, tier: entry.model.tier, score };
}

const isNearlySpent = (candidate: Candidate) =>
  candidate.headroom.state !== "unknown" &&
  (candidate.headroom.percent ?? 100) < AUTO_ROUTING_SCARCITY_HEADROOM;

export function routeAuto(input: AutoRouteInput): AutoRouteResult {
  const policy = input.policy ?? resolveProjectAutoModePolicy(input.settings, input.projectId);
  const { role, demand } = input;
  const staleAfterMs = input.staleAfterMs ?? AUTO_ROUTING_STALE_USAGE_MS;
  const scan = scanCandidates(input, minimumTier(role, demand));
  const { filtered, consideredCount } = scan;

  if (scan.qualifying.length === 0) {
    return {
      status: "blocked",
      policy,
      role,
      demand,
      reasons: [blockedReason(scan)],
      consideredCount,
      filteredCount: filtered.length,
      filtered,
    };
  }

  const reasons = new Set<AutoRoutingReasonCode>();
  const review = applyReviewIndependence(scan.qualifying, input);
  for (const entry of review.authorEntries) {
    filtered.push({
      providerInstanceId: entry.provider.instanceId,
      driver: entry.provider.driver,
      model: entry.model.slug,
      reason: "author_excluded",
    });
  }
  if (review.reason) reasons.add(review.reason);

  // Runtime mode is a preference over the filter, not a score term: losing a mode is never traded for fit.
  const keepingMode = review.pool.filter((entry) =>
    keepsRuntimeMode(entry.provider, input.runtimeMode),
  );
  const pool = keepingMode.length > 0 ? keepingMode : review.pool;

  const weights = AUTO_ROUTING_POLICY_WEIGHTS[policy];
  const candidates = pool.map((entry) => scoreCandidate(entry, input, weights, staleAfterMs));

  // A task started on a nearly spent model tends to hit the limit after it has done work, where it
  // is no longer rerouted. So such a model yields to any candidate that still has room, whatever
  // its provider or tier fit.
  const withRoom = candidates.filter((candidate) => !isNearlySpent(candidate));
  const setAside = withRoom.length > 0 && withRoom.length < candidates.length;
  const eligible = setAside ? withRoom : candidates;
  // A lead's demand is only a preference, so the lead never counts as deep work here.
  const preserved =
    setAside &&
    (demand !== "deep" || role === "lead") &&
    candidates.some((candidate) => candidate.tier === "frontier" && isNearlySpent(candidate));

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
  const alternatives: AutoRouteAlternative[] = ranked.slice(1).map((candidate) => ({
    selection: selectionFor(candidate, demand),
    ...(candidate.tier ? { tier: candidate.tier } : {}),
    headroomState: candidate.headroom.state,
    ...(candidate.headroom.percent !== undefined
      ? { headroomPercent: candidate.headroom.percent }
      : {}),
    score: candidate.score,
  }));

  return {
    status: "selected",
    selection: selectionFor(best, demand),
    decision: {
      policy,
      role,
      demand,
      reasons: reasonList,
      consideredCount,
      filteredCount: filtered.length,
    },
    ...(best.tier ? { tier: best.tier } : {}),
    headroomState: best.headroom.state,
    ...(best.headroom.percent !== undefined ? { headroomPercent: best.headroom.percent } : {}),
    reasons: reasonList,
    consideredCount,
    filteredCount: filtered.length,
    filtered,
    alternatives,
  };
}
