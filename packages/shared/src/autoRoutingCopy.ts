import type {
  AutoModePolicy,
  AutoRouteBlockedResult,
  AutoRoutingFilterReason,
  AutoRoutingReasonCode,
  AutoRoutingRole,
} from "@drgloo/contracts";
import { msg } from "gt-i18n";
import type { MessageResolver } from "./messageResolver.ts";
import { bridgeResolver } from "./resolveMarked.ts";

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
  rerouted: msg("Switched models after a provider failure or usage limit"),
  default_model_tiebreak: msg("Provider's default model chosen between equal options"),
  no_qualifying_candidates: msg("No model is currently usable"),
  no_model_meets_tier: msg("No available model is strong enough for this task"),
  no_connected_providers: msg("No provider is connected"),
  all_providers_excluded: msg("Every connected provider is turned off for Auto or this project"),
  runtime_mode_reduced: msg("No usable model offers this permission mode"),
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
  incompatible_version: msg("Installed version does not work with Tempo"),
  hidden: msg("Hidden in the model picker"),
  interaction_mode_unsupported: msg("Provider has no plan mode"),
  runtime_mode_unsupported: msg("Provider does not offer the requested permission mode"),
  no_models: msg("Provider lists no models"),
};

/** One line naming why Auto found no model, with each provider's blocker once. */
export function describeAutoRouteBlocked(
  result: Pick<AutoRouteBlockedResult, "reasons" | "filtered">,
  resolve: MessageResolver = bridgeResolver(),
): string {
  resolve = bridgeResolver(resolve);
  const reasons = result.reasons.map((code) => resolve(AUTO_ROUTING_REASON_COPY[code]));
  const blockers = new Map<string, string>();
  for (const entry of result.filtered) {
    const key = `${entry.providerInstanceId}:${entry.reason}`;
    if (blockers.has(key)) continue;
    blockers.set(
      key,
      `${entry.providerInstanceId}: ${resolve(AUTO_ROUTING_FILTER_REASON_COPY[entry.reason])}`,
    );
  }
  return [reasons.join(". "), [...blockers.values()].join("; ")]
    .filter((part) => part.length > 0)
    .join(". ");
}

export const AUTO_ROUTING_ROLE_COPY: Readonly<Record<AutoRoutingRole, string>> = {
  lead: msg({ context: "role of the agent that leads an Auto thread" })`Lead` as string,
  implementation: msg({ context: "role of a delegated agent" })`Implementation` as string,
  research: msg({ context: "role of a delegated agent" })`Research` as string,
  review: msg({ context: "role of a delegated agent" })`Review` as string,
  design: msg({ context: "role of a delegated agent" })`Design` as string,
  test: msg({ context: "role of a delegated agent" })`Testing` as string,
  general: msg({ context: "role of a delegated agent" })`General` as string,
};

export const AUTO_MODE_POLICY_COPY: Readonly<
  Record<AutoModePolicy, { readonly label: string; readonly description: string }>
> = {
  balanced: {
    label: msg({ context: "Auto mode policy" })`Balanced` as string,
    description: msg("Strong models for hard work, lighter ones for routine tasks"),
  },
  quality: {
    label: msg({ context: "Auto mode policy" })`Quality` as string,
    description: msg("Prefers the strongest model available"),
  },
  speed: {
    label: msg({ context: "Auto mode policy" })`Speed` as string,
    description: msg("Prefers fast models"),
  },
  cost_efficient: {
    label: msg({ context: "Auto mode policy" })`Cost efficient` as string,
    description: msg("Saves usage by preferring lighter models"),
  },
};
