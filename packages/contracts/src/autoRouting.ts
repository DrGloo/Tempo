import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  NonNegativeInt,
  ProjectId,
  RunId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";
import { ProviderDriverKind, ProviderInstanceId } from "./providerInstance.ts";
import type { ProviderInteractionMode, RuntimeMode } from "./providerPolicy.ts";
import type { ServerProvider } from "./server.ts";
import type { ServerSettings } from "./settings.ts";

export const ModelTier = Schema.Literals(["frontier", "standard", "fast"]);
export type ModelTier = typeof ModelTier.Type;

export const AutoModePolicy = Schema.Literals(["balanced", "quality", "speed", "cost_efficient"]);
export type AutoModePolicy = typeof AutoModePolicy.Type;

export const DEFAULT_AUTO_MODE_POLICY: AutoModePolicy = "balanced";

export const AutoRoutingDemand = Schema.Literals(["light", "standard", "deep"]);
export type AutoRoutingDemand = typeof AutoRoutingDemand.Type;

export const AutoRoutingRole = Schema.Literals([
  "lead",
  "implementation",
  "research",
  "review",
  "design",
  "test",
  "general",
]);
export type AutoRoutingRole = typeof AutoRoutingRole.Type;

export const AutoRoutingReasonCode = Schema.Literals([
  "tier_match",
  "usage_headroom",
  "same_provider_as_parent",
  "frontier_preserved",
  "unknown_capability",
  "stale_usage",
  "unknown_usage",
  "review_independence",
  "no_independent_model",
  "rerouted",
  "default_model_tiebreak",
  "no_qualifying_candidates",
  "no_model_meets_tier",
  "no_connected_providers",
  "all_providers_excluded",
  "runtime_mode_reduced",
]);
export type AutoRoutingReasonCode = typeof AutoRoutingReasonCode.Type;

export const AutoRoutingFilterReason = Schema.Literals([
  "disabled",
  "not_installed",
  "unauthenticated",
  "error",
  "unavailable",
  "no_adapter",
  "project_disabled",
  "excluded",
  "legacy",
  "exhausted",
  "below_required_tier",
  "author_excluded",
  "incompatible_version",
  "hidden",
  "interaction_mode_unsupported",
  "runtime_mode_unsupported",
  "no_models",
]);
export type AutoRoutingFilterReason = typeof AutoRoutingFilterReason.Type;

export const ModelRouting = Schema.Struct({
  mode: Schema.Literal("auto"),
  policy: Schema.optional(AutoModePolicy),
});
export type ModelRouting = typeof ModelRouting.Type;

export const AutoRouteModelRef = Schema.Struct({
  providerInstanceId: ProviderInstanceId,
  model: TrimmedNonEmptyString,
});
export type AutoRouteModelRef = typeof AutoRouteModelRef.Type;

/** Why a task left its first model: a code, never the provider's message. */
export const RoutingDecisionRerouteReason = Schema.Literals([
  "usage_limit",
  "provider_unavailable",
]);
export type RoutingDecisionRerouteReason = typeof RoutingDecisionRerouteReason.Type;

export const RoutingDecisionReroute = Schema.Struct({
  providerInstanceId: ProviderInstanceId,
  model: TrimmedNonEmptyString,
  reason: Schema.optional(RoutingDecisionRerouteReason),
  /** Set on a replacement lead run: the failed run of the same message it replaced. */
  runId: Schema.optional(RunId),
});
export type RoutingDecisionReroute = typeof RoutingDecisionReroute.Type;

/** Why Auto settled a lead recovery claim without starting a replacement: a code, never a message. */
export const AutoLeadRecoveryDeclineReason = Schema.Literals([
  "no_route",
  "superseded",
  "stopped",
  "changed",
  "input_unavailable",
]);
export type AutoLeadRecoveryDeclineReason = typeof AutoLeadRecoveryDeclineReason.Type;

/** How Auto settled the one recovery a rejected lead run may have; absent while it is pending. */
export const AutoLeadRecovery = Schema.Union([
  Schema.Struct({ state: Schema.Literal("replaced"), runId: RunId }),
  Schema.Struct({ state: Schema.Literal("declined"), reason: AutoLeadRecoveryDeclineReason }),
]);
export type AutoLeadRecovery = typeof AutoLeadRecovery.Type;

const AutoStrength = Schema.Literals(["low", "medium", "high"]);
export const AutoDimensions = Schema.Struct({
  reasoning: Schema.optional(AutoStrength),
  generation: Schema.optional(AutoStrength),
  debugging: Schema.optional(AutoStrength),
  tools: Schema.optional(AutoStrength),
});
export type AutoDimensions = typeof AutoDimensions.Type;

export const AutoModelProfile = Schema.Struct({
  strengths: AutoDimensions,
  family: Schema.optional(TrimmedNonEmptyString),
  supportsTools: Schema.optional(Schema.Boolean),
});

export const AutoCacheState = Schema.Literals(["warm", "expired", "unknown"]);
export interface AutoIncumbent extends AutoRouteModelRef {
  readonly demand: AutoRoutingDemand;
  readonly policy: AutoModePolicy;
  readonly cache: typeof AutoCacheState.Type;
  readonly inputTokens?: number | undefined;
}

export const AutoTurnPlan = Schema.Struct({
  version: Schema.Literal(1),
  dimensions: AutoDimensions,
  estimated: Schema.Boolean,
  cache: AutoCacheState,
  scarce: Schema.optional(Schema.Literal(true)),
  allowRecovery: Schema.optional(Schema.Literal(true)),
  ownership: Schema.Literals(["initial", "retained", "changed", "unavailable"]),
  effort: Schema.optional(TrimmedNonEmptyString),
  reviewPeer: Schema.optional(AutoRouteModelRef),
  critics: Schema.optional(Schema.Struct({ standard: AutoRouteModelRef, deep: AutoRouteModelRef })),
});

export const AutoWorkflow = Schema.Literals(["single", "cascade", "critique"]);
export type AutoWorkflow = typeof AutoWorkflow.Type;

/** Cascade plans a judge and an optional stronger repair; critique plans two critics of one draft. */
export const AutoReviewSlotId = Schema.Literals(["judge", "repair", "correctness", "regression"]);
export type AutoReviewSlotId = typeof AutoReviewSlotId.Type;

export const AutoReviewSlotState = Schema.Literals([
  "planned",
  "running",
  "completed",
  "failed",
  "timed_out",
  "cancelled",
  "skipped",
  "unavailable",
]);
export type AutoReviewSlotState = typeof AutoReviewSlotState.Type;

export const AutoReviewVerdict = Schema.Literals([
  "accepted",
  "rejected",
  "inconclusive",
  "proposed",
]);
export type AutoReviewVerdict = typeof AutoReviewVerdict.Type;

export const AutoReviewSlotReason = Schema.Literals([
  "omitted",
  "stopped",
  "no_stronger_model",
  "reviewer_unavailable",
  "isolation_unsupported",
  "invalid_result",
  "provider_error",
]);
export type AutoReviewSlotReason = typeof AutoReviewSlotReason.Type;

/** One planned automatic check. Holds identifiers, digests and counts only, never brief or finding text. */
export const AutoReviewSlot = Schema.Struct({
  id: AutoReviewSlotId,
  reviewer: Schema.optional(AutoRouteModelRef),
  state: AutoReviewSlotState,
  requestDigest: Schema.optional(TrimmedNonEmptyString),
  draftDigest: Schema.optional(TrimmedNonEmptyString),
  reservedAt: Schema.optional(IsoDateTime),
  deadlineAt: Schema.optional(IsoDateTime),
  settledAt: Schema.optional(IsoDateTime),
  verdict: Schema.optional(AutoReviewVerdict),
  score: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 5 }))),
  findings: Schema.optional(NonNegativeInt),
  reason: Schema.optional(AutoReviewSlotReason),
});
export type AutoReviewSlot = typeof AutoReviewSlot.Type;

/** Managed review for one logical lead turn; absent when the turn used advisory review or none. */
export const AutoReviewPlan = Schema.Struct({
  version: Schema.Literal(1),
  maxStarts: NonNegativeInt,
  starts: NonNegativeInt,
  slots: Schema.Array(AutoReviewSlot),
});
export type AutoReviewPlan = typeof AutoReviewPlan.Type;

export const RoutingDecision = Schema.Struct({
  workflow: Schema.optional(AutoWorkflow),
  plan: Schema.optional(AutoTurnPlan),
  review: Schema.optional(AutoReviewPlan),
  policy: AutoModePolicy,
  role: AutoRoutingRole,
  demand: AutoRoutingDemand,
  reasons: Schema.Array(AutoRoutingReasonCode),
  consideredCount: NonNegativeInt,
  filteredCount: NonNegativeInt,
  reroutedFrom: Schema.optional(RoutingDecisionReroute),
  /** On a failed lead run whose rejection Auto tried to recover from. */
  recovery: Schema.optional(AutoLeadRecovery),
  /** A review's author, kept so a reroute stays independent of it. */
  authorModel: Schema.optional(AutoRouteModelRef),
});
export type RoutingDecision = typeof RoutingDecision.Type;

export const AutoRouteUsageHeadroomState = Schema.Literals(["known", "stale", "unknown"]);
export type AutoRouteUsageHeadroomState = typeof AutoRouteUsageHeadroomState.Type;

export const AutoRouteFilteredCandidate = Schema.Struct({
  providerInstanceId: ProviderInstanceId,
  driver: ProviderDriverKind,
  model: Schema.optional(TrimmedNonEmptyString),
  reason: AutoRoutingFilterReason,
});
export type AutoRouteFilteredCandidate = typeof AutoRouteFilteredCandidate.Type;

export const AutoRouteAlternative = Schema.Struct({
  selection: ModelSelection,
  tier: Schema.optional(ModelTier),
  headroomState: AutoRouteUsageHeadroomState,
  headroomPercent: Schema.optional(Schema.Number),
  score: Schema.Number,
});
export type AutoRouteAlternative = typeof AutoRouteAlternative.Type;

export const AutoRouteExclude = Schema.Struct({
  providerInstanceIds: Schema.optional(Schema.Array(ProviderInstanceId)),
  models: Schema.optional(Schema.Array(AutoRouteModelRef)),
  authorModel: Schema.optional(AutoRouteModelRef),
});
export type AutoRouteExclude = typeof AutoRouteExclude.Type;

export const AutoRouteSelectedResult = Schema.Struct({
  status: Schema.Literal("selected"),
  selection: ModelSelection,
  decision: RoutingDecision,
  tier: Schema.optional(ModelTier),
  headroomState: AutoRouteUsageHeadroomState,
  headroomPercent: Schema.optional(Schema.Number),
  reasons: Schema.Array(AutoRoutingReasonCode),
  consideredCount: NonNegativeInt,
  filteredCount: NonNegativeInt,
  filtered: Schema.Array(AutoRouteFilteredCandidate),
  alternatives: Schema.Array(AutoRouteAlternative),
});
export type AutoRouteSelectedResult = typeof AutoRouteSelectedResult.Type;

export const AutoRouteBlockedResult = Schema.Struct({
  status: Schema.Literal("blocked"),
  policy: AutoModePolicy,
  role: AutoRoutingRole,
  demand: AutoRoutingDemand,
  reasons: Schema.Array(AutoRoutingReasonCode),
  consideredCount: NonNegativeInt,
  filteredCount: NonNegativeInt,
  filtered: Schema.Array(AutoRouteFilteredCandidate),
});
export type AutoRouteBlockedResult = typeof AutoRouteBlockedResult.Type;

export const AutoRouteResult = Schema.Union([AutoRouteSelectedResult, AutoRouteBlockedResult]);
export type AutoRouteResult = typeof AutoRouteResult.Type;

export interface AutoRouteInput {
  readonly exhaustedModels?: ReadonlyArray<AutoRouteModelRef>;
  readonly dimensions?: AutoDimensions | undefined;
  readonly incumbent?: AutoIncumbent | undefined;
  readonly requireIndependentReview?: boolean | undefined;
  readonly requiresTools?: boolean | undefined;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly settings: Pick<
    ServerSettings,
    "autoMode" | "providerInstances" | "projectSettingsOverrides" | "providerModelPreferences"
  >;
  readonly projectId: ProjectId | null;
  readonly now: number;
  readonly role: AutoRoutingRole;
  readonly demand: AutoRoutingDemand;
  /** Absent: the project's policy, then the server's. */
  readonly policy?: AutoModePolicy | undefined;
  readonly parentProviderInstanceId?: ProviderInstanceId | null | undefined;
  readonly exclude?: AutoRouteExclude | undefined;
  /** Server only: instances with a registered orchestration adapter. Clients omit it. */
  readonly supportedAdapterInstanceIds?: ReadonlySet<ProviderInstanceId> | undefined;
  /** The run's runtime mode; candidates that keep it are preferred. */
  readonly runtimeMode?: RuntimeMode | undefined;
  /** The caller asked for `runtimeMode` explicitly, so candidates without it are filtered out. */
  readonly requireRuntimeMode?: boolean | undefined;
  readonly interactionMode?: ProviderInteractionMode | undefined;
  /** Usage checked longer ago than this is marked stale. */
  readonly staleAfterMs?: number | undefined;
}

export const DEFAULT_AUTO_MODE_MAX_CONCURRENT_AGENTS = 4;
export const MIN_AUTO_MODE_MAX_CONCURRENT_AGENTS = 1;
export const MAX_AUTO_MODE_MAX_CONCURRENT_AGENTS = 16;

export const AutoModeMaxConcurrentAgents = Schema.Int.check(
  Schema.isBetween({
    minimum: MIN_AUTO_MODE_MAX_CONCURRENT_AGENTS,
    maximum: MAX_AUTO_MODE_MAX_CONCURRENT_AGENTS,
  }),
);
export type AutoModeMaxConcurrentAgents = typeof AutoModeMaxConcurrentAgents.Type;

/** A tier the user gave a model that reports none. A reported tier always wins over it. */
export const AutoModeModelTier = Schema.Struct({
  providerInstanceId: ProviderInstanceId,
  model: TrimmedNonEmptyString,
  tier: ModelTier,
});
export type AutoModeModelTier = typeof AutoModeModelTier.Type;

export const AutoModeSettings = Schema.Struct({
  policy: AutoModePolicy.pipe(Schema.withDecodingDefault(Effect.succeed(DEFAULT_AUTO_MODE_POLICY))),
  maxConcurrentAgents: AutoModeMaxConcurrentAgents.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_AUTO_MODE_MAX_CONCURRENT_AGENTS)),
  ),
  excludedProviderInstanceIds: Schema.Array(ProviderInstanceId).pipe(
    Schema.withDecodingDefault(Effect.succeed([])),
  ),
  modelTiers: Schema.Array(AutoModeModelTier).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  leadRecovery: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  managedReview: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
});
export type AutoModeSettings = typeof AutoModeSettings.Type;

export const DEFAULT_AUTO_MODE_SETTINGS: AutoModeSettings = {
  policy: DEFAULT_AUTO_MODE_POLICY,
  maxConcurrentAgents: DEFAULT_AUTO_MODE_MAX_CONCURRENT_AGENTS,
  excludedProviderInstanceIds: [],
  modelTiers: [],
  leadRecovery: true,
  managedReview: true,
};

export const AutoModeSettingsPatch = Schema.Struct({
  policy: Schema.optionalKey(AutoModePolicy),
  maxConcurrentAgents: Schema.optionalKey(AutoModeMaxConcurrentAgents),
  excludedProviderInstanceIds: Schema.optionalKey(Schema.Array(ProviderInstanceId)),
  modelTiers: Schema.optionalKey(Schema.Array(AutoModeModelTier)),
  leadRecovery: Schema.optionalKey(Schema.Boolean),
  managedReview: Schema.optionalKey(Schema.Boolean),
});
export type AutoModeSettingsPatch = typeof AutoModeSettingsPatch.Type;
