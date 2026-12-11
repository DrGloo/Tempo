import {
  type AutoRouteBlockedResult,
  type AutoRouteInput,
  type AutoRouteResult,
  type AutoRoutingReasonCode,
  type ModelRouting,
  type OrchestrationV2Run,
  type ProjectId,
  type ProviderInstanceId,
  type ProviderInteractionMode,
  type RoutingDecision,
  type RuntimeMode,
  type ServerProvider,
  resolveProjectAutoModePolicy,
} from "@drgloo/contracts";
import { autoLeadDemandForPolicy, routeAuto } from "@drgloo/shared/autoRouting";
import { AUTO_ROUTING_REASON_COPY, AUTO_ROUTING_ROLE_COPY } from "@drgloo/shared/autoRoutingCopy";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType as MessageResolver } from "gt-i18n/types";

export const AUTO_MODEL_ROUTING: ModelRouting = { mode: "auto" };

export function isAutoModelRouting(
  routing: ModelRouting | null | undefined,
): routing is ModelRouting {
  return routing?.mode === "auto";
}

export function isThreadInAuto(
  thread: { readonly modelRouting?: ModelRouting | null | undefined } | null | undefined,
): boolean {
  return isAutoModelRouting(thread?.modelRouting);
}

export type AutoLeadPreviewSettings = AutoRouteInput["settings"];

export interface AutoLeadPreviewInput {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly settings: AutoLeadPreviewSettings;
  readonly projectId: ProjectId | null;
  readonly routing?: ModelRouting | null | undefined;
  /** The draft's modes, so the preview prefers the providers the server would. */
  readonly runtimeMode?: RuntimeMode | undefined;
  readonly interactionMode?: ProviderInteractionMode | undefined;
  /** Defaults to the newest snapshot's probe time, so the preview changes only with snapshots. */
  readonly now?: number;
}

function newestProbeTime(providers: ReadonlyArray<ServerProvider>): number {
  let newest = 0;
  for (const provider of providers) {
    const checkedAt = Date.parse(provider.checkedAt);
    if (checkedAt > newest) newest = checkedAt;
  }
  return newest;
}

// Snapshots and settings are replaced, never mutated, so their identity is a sound cache key.
const previewCache = new WeakMap<
  ReadonlyArray<ServerProvider>,
  WeakMap<AutoLeadPreviewSettings, Map<string, AutoRouteResult>>
>();

function cachedPreviewsFor(
  providers: ReadonlyArray<ServerProvider>,
  settings: AutoLeadPreviewSettings,
): Map<string, AutoRouteResult> {
  let bySettings = previewCache.get(providers);
  if (!bySettings) {
    bySettings = new WeakMap();
    previewCache.set(providers, bySettings);
  }
  let byKey = bySettings.get(settings);
  if (!byKey) {
    byKey = new Map();
    bySettings.set(settings, byKey);
  }
  return byKey;
}

/**
 * The lead model the server would pick for a new Auto thread right now. A preview only: it omits
 * what only the server knows (registered adapters, the folder's workspace models, the refresh
 * interval), and the server routes again from its own snapshots at dispatch.
 */
export function previewAutoLeadRoute(input: AutoLeadPreviewInput): AutoRouteResult {
  const policy =
    input.routing?.policy ?? resolveProjectAutoModePolicy(input.settings, input.projectId);
  const cachedPreviews = cachedPreviewsFor(input.providers, input.settings);
  const key = [input.projectId ?? "", policy, input.runtimeMode, input.interactionMode].join(
    "\u0000",
  );
  const cached = cachedPreviews.get(key);
  if (cached) return cached;
  const result = routeAuto({
    providers: input.providers,
    settings: input.settings,
    projectId: input.projectId,
    now: input.now ?? newestProbeTime(input.providers),
    role: "lead",
    demand: autoLeadDemandForPolicy(policy),
    policy,
    runtimeMode: input.runtimeMode,
    interactionMode: input.interactionMode,
  });
  cachedPreviews.set(key, result);
  return result;
}

// Most decisive first: a reason that changed the outcome beats one that merely describes it.
const REASON_PRIORITY: ReadonlyArray<AutoRoutingReasonCode> = [
  "rerouted",
  "review_independence",
  "no_independent_model",
  "frontier_preserved",
  "same_provider_as_parent",
  "runtime_mode_reduced",
  "tier_match",
  "usage_headroom",
  "unknown_capability",
  "unknown_usage",
  "stale_usage",
  "default_model_tiebreak",
  "no_model_meets_tier",
  "no_qualifying_candidates",
  "no_connected_providers",
  "all_providers_excluded",
];

export function primaryRoutingReason(
  decision: Pick<RoutingDecision, "reasons" | "reroutedFrom">,
): AutoRoutingReasonCode | null {
  if (decision.reroutedFrom) return "rerouted";
  for (const reason of REASON_PRIORITY) {
    if (decision.reasons.includes(reason)) return reason;
  }
  return decision.reasons[0] ?? null;
}

/**
 * The router's blocked result when this run is an Auto dispatch that reached no provider and the
 * thread is still in Auto. A thread that left Auto runs its picked model, so nothing is blocked.
 */
export function autoRoutingBlockedResult(
  run: Pick<OrchestrationV2Run, "routingBlocked" | "status"> | null | undefined,
  thread: { readonly modelRouting?: ModelRouting | null | undefined } | null | undefined,
): AutoRouteBlockedResult | null {
  if (!isThreadInAuto(thread)) return null;
  return run?.status === "failed" ? (run.routingBlocked ?? null) : null;
}

function reroutedCopy(
  from: NonNullable<RoutingDecision["reroutedFrom"]>,
  providerName: (instanceId: ProviderInstanceId) => string,
) {
  const provider = providerName(from.providerInstanceId);
  const model = from.model;
  switch (from.reason) {
    case "usage_limit":
      return msg("Moved from {provider} {model} after a usage limit", { provider, model });
    case "provider_unavailable":
      return msg("Moved from {provider} {model} while it was unavailable", { provider, model });
    default:
      return msg("Moved from {provider} {model}", { provider, model });
  }
}

export interface RoutingDecisionSummary {
  readonly role: string;
  /** One line: the reroute when there was one, else the most decisive reason. */
  readonly reason: string | null;
}

/** What an agents list shows for an Auto-routed agent: its role and why it got its model. */
export function describeRoutingDecision(
  decision: RoutingDecision,
  providerName: (instanceId: ProviderInstanceId) => string,
  resolve: MessageResolver = mFallback,
): RoutingDecisionSummary {
  const role = String(resolve(AUTO_ROUTING_ROLE_COPY[decision.role] as never));
  if (decision.reroutedFrom) {
    return {
      role,
      reason: String(resolve(reroutedCopy(decision.reroutedFrom, providerName) as never)),
    };
  }
  const reason = primaryRoutingReason(decision);
  return {
    role,
    reason: reason === null ? null : String(resolve(AUTO_ROUTING_REASON_COPY[reason] as never)),
  };
}
