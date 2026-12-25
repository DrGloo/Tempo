import {
  type AutoReviewSlot,
  type AutoRouteBlockedResult,
  type AutoRouteInput,
  type AutoRouteResult,
  type AutoRoutingReasonCode,
  type ModelRouting,
  type RoutingDecision,
} from "@drgloo/contracts/autoRouting";
import { type EnvironmentId, type ProjectId } from "@drgloo/contracts/baseSchemas";
import {
  type OrchestrationV2Run,
  type OrchestrationV2ThreadProjection,
} from "@drgloo/contracts/orchestrationV2";
import { type ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type ProviderInteractionMode, type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { type ServerProvider } from "@drgloo/contracts/server";
import { resolveProjectAutoModePolicy } from "@drgloo/contracts/settings";
import { settleAutoReviewPlan } from "@drgloo/shared/autoReview";
import { autoLeadDemandForPolicy, routeAuto } from "@drgloo/shared/autoRouting";
import { AUTO_ROUTING_REASON_COPY, AUTO_ROUTING_ROLE_COPY } from "@drgloo/shared/autoRoutingCopy";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType as MessageResolver } from "gt-i18n/types";

import { secondTick, toServerClock } from "./clock.ts";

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

/** A completion wake continues the original plan. Never borrow a decision from an unrelated turn. */
export function autoTurnDecision(
  projection: Pick<OrchestrationV2ThreadProjection, "runs" | "messages"> | null | undefined,
  latest: OrchestrationV2Run | null | undefined,
): RoutingDecision | undefined {
  if (latest?.routing || !projection || !latest?.workStartedAt) return latest?.routing;
  let run = latest;
  while (run.workStartedAt) {
    const parentId = projection.messages.find((message) => message.id === run.userMessageId)
      ?.delegatedCompletion?.parentRunId;
    if (!parentId) return undefined;
    const parent = projection.runs.find((candidate) => candidate.id === parentId);
    if (!parent || parent.ordinal >= run.ordinal) return undefined;
    if (parent.routing) return parent.routing.review ? parent.routing : undefined;
    run = parent;
  }
  return undefined;
}

function reviewOutcome(slot: AutoReviewSlot) {
  switch (slot.state) {
    case "planned":
      return msg("Review planned");
    case "running":
      return msg("Review in progress");
    case "cancelled":
      return msg("Review cancelled");
    case "timed_out":
      return msg("Review timed out");
    case "completed":
      switch (slot.verdict) {
        case "accepted":
          return msg("Review accepted");
        case "rejected":
          return msg("Review rejected");
        case "proposed":
          return msg("Repair proposed");
        default:
          return msg("Review inconclusive");
      }
    default:
      if (slot.reason === "no_stronger_model") return msg("No stronger model available");
      if (slot.reason === "isolation_unsupported") return msg("Isolated review unavailable");
      if (slot.reason === "invalid_result") return msg("Invalid review result");
      if (slot.state === "skipped") return msg("Review skipped");
      if (slot.state === "failed") return msg("Review failed");
      return msg("Review unavailable");
  }
}

export function autoTurnSummary(
  decision: RoutingDecision | undefined,
  resolve: MessageResolver = mFallback,
  environmentId?: EnvironmentId | null,
): string | null {
  if (!decision || decision.role !== "lead") return null;
  const parts: string[] = [];
  if (decision.reroutedFrom) {
    parts.push(String(resolve(reroutedCopy(decision.reroutedFrom, String) as never)));
  } else if (decision.plan?.ownership === "retained") {
    parts.push(String(resolve(msg("Kept the same model") as never)));
  } else if (decision.plan?.ownership === "changed" || decision.plan?.ownership === "unavailable") {
    parts.push(String(resolve(msg("Switched models") as never)));
  }
  if (decision.recovery?.state === "declined") {
    parts.push(String(resolve(msg("No automatic retry") as never)));
  }
  const slots = decision.review?.slots.some((slot) => slot.state === "running")
    ? settleAutoReviewPlan(decision.review, {
        now: environmentId
          ? toServerClock(environmentId, secondTick.getSnapshot())
          : secondTick.getSnapshot(),
        turnEnded: false,
      }).slots
    : decision.review?.slots;
  if (slots?.length && (!decision.workflow || slots.some((slot) => slot.state !== "planned"))) {
    const rejected = slots.some((slot) => slot.id === "judge" && slot.verdict === "rejected");
    for (const slot of slots) {
      // A conditional repair is not a second review that the lead skipped on acceptance.
      if (slot.id === "repair" && !slot.reservedAt && !rejected) continue;
      parts.push(String(resolve(reviewOutcome(slot) as never)));
    }
    return parts.join(" · ") || null;
  }
  switch (decision.workflow) {
    case "single":
      parts.push(String(resolve(msg("Auto selected a single model") as never)));
      break;
    case "cascade":
      parts.push(String(resolve(msg("One independent review planned") as never)));
      break;
    case "critique":
      parts.push(String(resolve(msg("Two independent reviews planned") as never)));
      break;
  }
  return parts.join(" · ") || null;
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
