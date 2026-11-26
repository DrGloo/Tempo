import type {
  AutoRouteBlockedResult,
  AutoRoutingFilterReason,
  AutoRoutingReasonCode,
} from "@drgloo/contracts";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

export const AUTO_ROUTING_REASON_COPY: Readonly<Record<AutoRoutingReasonCode, string>> = {
  tier_match: msg("Model tier fits the task"),
  usage_headroom: msg("Plenty of usage left"),
  same_provider_as_parent: msg("Same provider as the parent thread"),
  frontier_preserved: msg("Saving the strongest model's usage for harder work"),
  unknown_capability: msg("Model capability is unknown"),
  stale_usage: msg("Usage data may be out of date"),
  unknown_usage: msg("Usage is not reported"),
  review_independence: msg("Reviewing with a different model than the author"),
  no_independent_model: msg("No other model was available to review"),
  rerouted: msg("Switched models after a usage limit"),
  default_model_tiebreak: msg("Provider's default model chosen between equal options"),
  no_qualifying_candidates: msg("No model is currently usable"),
  no_model_meets_tier: msg("No available model is strong enough for this task"),
  no_connected_providers: msg("No provider is connected"),
};

export const AUTO_ROUTING_FILTER_REASON_COPY: Readonly<Record<AutoRoutingFilterReason, string>> = {
  disabled: msg("Provider is disabled"),
  not_installed: msg("Provider is not installed"),
  unauthenticated: msg("Provider is not signed in"),
  error: msg("Provider has an error"),
  unavailable: msg("Provider is unavailable"),
  no_adapter: msg("Provider cannot run delegated tasks"),
  project_disabled: msg("Provider is disabled for this project"),
  excluded: msg("Excluded from Auto"),
  legacy: msg("Legacy model"),
  exhausted: msg("Usage limit reached"),
  below_required_tier: msg("Not strong enough for this task"),
  author_excluded: msg("Author of the work under review"),
};

/** One line naming why Auto found no model, with each provider's blocker once. */
export function describeAutoRouteBlocked(
  result: Pick<AutoRouteBlockedResult, "reasons" | "filtered">,
  resolve: MFunctionType = mFallback,
): string {
  const reasons = result.reasons.map((code) => resolve(AUTO_ROUTING_REASON_COPY[code]));
  const blockers = new Map<string, string>();
  for (const entry of result.filtered) {
    const key = `${entry.providerInstanceId}:${entry.reason}`;
    if (!blockers.has(key)) {
      blockers.set(
        key,
        `${entry.providerInstanceId}: ${resolve(AUTO_ROUTING_FILTER_REASON_COPY[entry.reason])}`,
      );
    }
  }
  return [reasons.join(". "), ...(blockers.size === 0 ? [] : [[...blockers.values()].join("; ")])]
    .filter((part) => part.length > 0)
    .join(". ");
}
