import {
  type AutoReviewPlan,
  type AutoReviewSlot,
  type AutoReviewSlotId,
  type AutoReviewSlotReason,
  type AutoReviewVerdict,
  type AutoRouteModelRef,
} from "@drgloo/contracts/autoRouting";
import * as DateTime from "effect/DateTime";

/** Automatic helper starts per logical lead turn, across judges, critics and repairs. */
const AUTO_REVIEW_MAX_STARTS = 2;
/** Combined question, draft and checks a lead may send one helper. */
export const AUTO_REVIEW_MATERIAL_MAX_BYTES = 16 * 1024;
/** Structured data a helper may return. */
export const AUTO_REVIEW_RESULT_MAX_BYTES = 16 * 1024;
/** Each attempt's deadline, counted from its reservation. */
export const AUTO_REVIEW_DEADLINE_MS = 90_000;

const encoder = new TextEncoder();
const isoAt = (millis: number) => DateTime.formatIso(DateTime.makeUnsafe(millis));
export const utf8ByteLength = (text: string) => encoder.encode(text).length;

const isCriticSlot = (id: AutoReviewSlotId) => id === "correctness" || id === "regression";

/** The slots a managed workflow offers its lead; one start per slot, never more than the budget. */
export function planAutoReview(
  input:
    | {
        readonly workflow: "cascade";
        readonly judge: AutoRouteModelRef;
        readonly repair: AutoRouteModelRef | undefined;
      }
    | {
        readonly workflow: "critique";
        readonly correctness: AutoRouteModelRef;
        readonly regression: AutoRouteModelRef;
      },
): AutoReviewPlan {
  const slots: ReadonlyArray<AutoReviewSlot> =
    input.workflow === "cascade"
      ? [
          { id: "judge", reviewer: input.judge, state: "planned" },
          input.repair === undefined
            ? { id: "repair", state: "unavailable", reason: "no_stronger_model" }
            : { id: "repair", reviewer: input.repair, state: "planned" },
        ]
      : [
          { id: "correctness", reviewer: input.correctness, state: "planned" },
          { id: "regression", reviewer: input.regression, state: "planned" },
        ];
  return { version: 1, maxStarts: AUTO_REVIEW_MAX_STARTS, starts: 0, slots };
}

const replaceSlot = (plan: AutoReviewPlan, next: AutoReviewSlot): AutoReviewPlan => ({
  ...plan,
  slots: plan.slots.map((slot) => (slot.id === next.id ? next : slot)),
});

const pastDeadline = (slot: AutoReviewSlot, now: number) => {
  const deadline = Date.parse(slot.deadlineAt ?? "");
  return !Number.isFinite(deadline) || now >= deadline;
};

/**
 * The plan as it stands at `now`: a running attempt past its deadline timed out, and once the
 * lead's turn has ended, unrequested slots were skipped and unfinished attempts cancelled. Pure, so
 * a client derives the same outcome from a snapshot that the server records.
 */
export function settleAutoReviewPlan(
  plan: AutoReviewPlan,
  input: { readonly now: number; readonly turnEnded: boolean },
): AutoReviewPlan {
  const iso = isoAt(input.now);
  let changed = false;
  const slots = plan.slots.map((slot): AutoReviewSlot => {
    if (slot.state === "running" && pastDeadline(slot, input.now)) {
      changed = true;
      return { ...slot, state: "timed_out", settledAt: slot.deadlineAt ?? iso };
    }
    if (!input.turnEnded) return slot;
    if (slot.state === "running") {
      changed = true;
      return { ...slot, state: "cancelled", reason: "stopped", settledAt: iso };
    }
    if (slot.state === "planned") {
      changed = true;
      return { ...slot, state: "skipped", reason: "omitted", settledAt: iso };
    }
    return slot;
  });
  return changed ? { ...plan, slots } : plan;
}

const SLOT_PROGRESS: Record<AutoReviewSlot["state"], number> = {
  planned: 0,
  running: 1,
  completed: 2,
  failed: 2,
  timed_out: 2,
  cancelled: 2,
  skipped: 2,
  unavailable: 2,
};

export const hasOpenAutoReviewSlots = (plan: AutoReviewPlan) =>
  plan.slots.some((slot) => SLOT_PROGRESS[slot.state] < 2);

/**
 * Slots only move forward and a charged start is never refunded, so a write carrying an older
 * copy of the run cannot reopen, restart or uncharge a slot. The first settlement wins.
 */
export function mergeAutoReviewPlan(
  recorded: AutoReviewPlan,
  incoming: AutoReviewPlan,
): AutoReviewPlan {
  let changed = incoming.starts < recorded.starts;
  const slots = incoming.slots.map((slot) => {
    const kept = recorded.slots.find((candidate) => candidate.id === slot.id);
    if (kept === undefined || SLOT_PROGRESS[slot.state] > SLOT_PROGRESS[kept.state]) return slot;
    if (kept !== slot) changed = true;
    return kept;
  });
  return changed
    ? { ...incoming, starts: Math.max(recorded.starts, incoming.starts), slots }
    : incoming;
}

/** Attempts that still hold one of the thread's Auto slots. */
export const runningAutoReviewCount = (plan: AutoReviewPlan | undefined, now: number) =>
  plan?.slots.filter((slot) => slot.state === "running" && !pastDeadline(slot, now)).length ?? 0;

/** Prefixes the decider's refusal so the MCP service can name the reason to the lead. */
export const AUTO_REVIEW_REFUSAL_PREFIX = "auto_review:";

export type AutoReviewRefusal =
  | "no_plan"
  | "unknown_slot"
  | "slot_unavailable"
  | "slot_settled"
  | "conflicting_request"
  | "material_too_large"
  | "budget_exhausted"
  | "concurrency_limit"
  | "draft_mismatch"
  | "repair_not_permitted"
  | "run_not_active";

export type AutoReviewReservation =
  | { readonly type: "reserved"; readonly plan: AutoReviewPlan; readonly slot: AutoReviewSlot }
  | { readonly type: "replay"; readonly slot: AutoReviewSlot }
  | { readonly type: "refused"; readonly reason: AutoReviewRefusal };

/**
 * Admits one helper start. Checks run before any charge, a reserved start stays charged, and an
 * identical request replays its slot instead of starting again. Callers apply it under the
 * parent thread's dispatch lock so parallel requests see each other's reservations.
 */
export function reserveAutoReview(
  current: AutoReviewPlan | undefined,
  request: {
    readonly slot: AutoReviewSlotId;
    readonly requestDigest: string;
    readonly draftDigest: string;
    readonly materialBytes: number;
    readonly now: number;
    /** Delegated tasks running outside this plan. */
    readonly otherRunning: number;
    readonly maxConcurrent: number;
  },
): AutoReviewReservation {
  if (current === undefined) return { type: "refused", reason: "no_plan" };
  const plan = settleAutoReviewPlan(current, { now: request.now, turnEnded: false });
  const slot = plan.slots.find((candidate) => candidate.id === request.slot);
  if (slot === undefined) return { type: "refused", reason: "unknown_slot" };
  if (slot.requestDigest !== undefined) {
    return slot.requestDigest === request.requestDigest
      ? { type: "replay", slot }
      : { type: "refused", reason: "conflicting_request" };
  }
  if (slot.state === "unavailable" || slot.reviewer === undefined) {
    return { type: "refused", reason: "slot_unavailable" };
  }
  if (slot.state !== "planned") return { type: "refused", reason: "slot_settled" };
  if (request.materialBytes > AUTO_REVIEW_MATERIAL_MAX_BYTES) {
    return { type: "refused", reason: "material_too_large" };
  }
  if (request.slot === "repair") {
    const judge = plan.slots.find((candidate) => candidate.id === "judge");
    if (judge?.state !== "completed" || judge.verdict !== "rejected") {
      return { type: "refused", reason: "repair_not_permitted" };
    }
    if (judge.draftDigest !== request.draftDigest)
      return { type: "refused", reason: "draft_mismatch" };
  }
  if (isCriticSlot(request.slot)) {
    const sibling = plan.slots.find(
      (candidate) => candidate.id !== request.slot && isCriticSlot(candidate.id),
    );
    if (sibling?.draftDigest !== undefined && sibling.draftDigest !== request.draftDigest) {
      return { type: "refused", reason: "draft_mismatch" };
    }
  }
  if (plan.starts >= plan.maxStarts) return { type: "refused", reason: "budget_exhausted" };
  if (request.otherRunning + runningAutoReviewCount(plan, request.now) >= request.maxConcurrent) {
    return { type: "refused", reason: "concurrency_limit" };
  }
  const reserved: AutoReviewSlot = {
    ...slot,
    state: "running",
    requestDigest: request.requestDigest,
    draftDigest: request.draftDigest,
    reservedAt: isoAt(request.now),
    deadlineAt: isoAt(request.now + AUTO_REVIEW_DEADLINE_MS),
  };
  return {
    type: "reserved",
    plan: { ...replaceSlot(plan, reserved), starts: plan.starts + 1 },
    slot: reserved,
  };
}

export type AutoReviewOutcome =
  | {
      readonly type: "result";
      readonly verdict: AutoReviewVerdict;
      readonly score?: number | undefined;
      readonly findings: number;
    }
  | { readonly type: "failed"; readonly reason: AutoReviewSlotReason };

/**
 * Records an attempt's outcome once. A result after the deadline, after Stop, or for a request the
 * slot no longer holds cannot revive or overwrite it.
 */
export function settleAutoReview(
  current: AutoReviewPlan,
  input: {
    readonly slot: AutoReviewSlotId;
    readonly requestDigest: string;
    readonly outcome: AutoReviewOutcome;
    readonly now: number;
    readonly runActive: boolean;
  },
): { readonly plan: AutoReviewPlan; readonly accepted: boolean } {
  const plan = settleAutoReviewPlan(current, { now: input.now, turnEnded: !input.runActive });
  const slot = plan.slots.find((candidate) => candidate.id === input.slot);
  if (slot?.state !== "running" || slot.requestDigest !== input.requestDigest) {
    return { plan, accepted: false };
  }
  const settledAt = isoAt(input.now);
  const next: AutoReviewSlot =
    input.outcome.type === "result"
      ? {
          ...slot,
          state: "completed",
          verdict: input.outcome.verdict,
          ...(input.outcome.score === undefined ? {} : { score: input.outcome.score }),
          findings: input.outcome.findings,
          settledAt,
        }
      : { ...slot, state: "failed", reason: input.outcome.reason, settledAt };
  return { plan: replaceSlot(plan, next), accepted: true };
}

export interface AutoReviewDefect {
  readonly issue: string;
  readonly evidence: string;
}

/**
 * The verdict a judge or critic result supports: 3–5 with evidence and no defects accepts, 1–2 rejects only with
 * a concrete defect, and anything else is inconclusive.
 */
export function autoReviewVerdict(result: {
  readonly score: number;
  readonly evidence: string;
  readonly defects: ReadonlyArray<AutoReviewDefect>;
}): AutoReviewVerdict {
  const concrete = result.defects.filter(
    (defect) => defect.issue.trim().length > 0 && defect.evidence.trim().length > 0,
  );
  if (!Number.isInteger(result.score) || result.score < 1 || result.score > 5)
    return "inconclusive";
  if (result.score >= 3)
    return result.evidence.trim().length > 0 && result.defects.length === 0
      ? "accepted"
      : "inconclusive";
  return concrete.length > 0 && concrete.length === result.defects.length
    ? "rejected"
    : "inconclusive";
}
