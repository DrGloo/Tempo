import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { NonNegativeInt, ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";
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
});
export type RoutingDecisionReroute = typeof RoutingDecisionReroute.Type;

export const AutoWorkflow = Schema.Literals(["single", "cascade", "critique"]);
export type AutoWorkflow = typeof AutoWorkflow.Type;

export const RoutingDecision = Schema.Struct({
  workflow: Schema.optional(AutoWorkflow),
  policy: AutoModePolicy,
  role: AutoRoutingRole,
  demand: AutoRoutingDemand,
  reasons: Schema.Array(AutoRoutingReasonCode),
  consideredCount: NonNegativeInt,
  filteredCount: NonNegativeInt,
  reroutedFrom: Schema.optional(RoutingDecisionReroute),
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
});
export type AutoModeSettings = typeof AutoModeSettings.Type;

export const DEFAULT_AUTO_MODE_SETTINGS: AutoModeSettings = {
  policy: DEFAULT_AUTO_MODE_POLICY,
  maxConcurrentAgents: DEFAULT_AUTO_MODE_MAX_CONCURRENT_AGENTS,
  excludedProviderInstanceIds: [],
  modelTiers: [],
};

export const AutoModeSettingsPatch = Schema.Struct({
  policy: Schema.optionalKey(AutoModePolicy),
  maxConcurrentAgents: Schema.optionalKey(AutoModeMaxConcurrentAgents),
  excludedProviderInstanceIds: Schema.optionalKey(Schema.Array(ProviderInstanceId)),
  modelTiers: Schema.optionalKey(Schema.Array(AutoModeModelTier)),
});
export type AutoModeSettingsPatch = typeof AutoModeSettingsPatch.Type;
