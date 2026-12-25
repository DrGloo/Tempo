import { describe, expect, it } from "vite-plus/test";
import { type AutoReviewPlan } from "@drgloo/contracts/autoRouting";
import { ProviderInstanceId } from "@drgloo/contracts/providerInstance";

import {
  AUTO_REVIEW_DEADLINE_MS,
  AUTO_REVIEW_MATERIAL_MAX_BYTES,
  autoReviewVerdict,
  mergeAutoReviewPlan,
  planAutoReview,
  reserveAutoReview,
  runningAutoReviewCount,
  settleAutoReview,
  settleAutoReviewPlan,
} from "./autoReview.ts";

const ref = (model: string) => ({ providerInstanceId: ProviderInstanceId.make("claude"), model });
const now = Date.parse("2026-12-15T12:00:00.000Z");
const cascade = planAutoReview({ workflow: "cascade", judge: ref("sonnet"), repair: ref("opus") });
const critique = planAutoReview({
  workflow: "critique",
  correctness: ref("opus"),
  regression: ref("sonnet"),
});

const reserve = (
  plan: AutoReviewPlan | undefined,
  overrides: Partial<Parameters<typeof reserveAutoReview>[1]> = {},
) =>
  reserveAutoReview(plan, {
    slot: "judge",
    requestDigest: "request-1",
    draftDigest: "draft-1",
    materialBytes: 100,
    now,
    otherRunning: 0,
    maxConcurrent: 4,
    ...overrides,
  });

const reserved = (result: ReturnType<typeof reserveAutoReview>) => {
  if (result.type !== "reserved") throw new Error(`expected a reservation, got ${result.type}`);
  return result.plan;
};

const judged = (verdict: "accepted" | "rejected") =>
  settleAutoReview(reserved(reserve(cascade)), {
    slot: "judge",
    requestDigest: "request-1",
    outcome: { type: "result", verdict, score: verdict === "accepted" ? 4 : 2, findings: 1 },
    now: now + 1_000,
    runActive: true,
  }).plan;

describe("planAutoReview", () => {
  it("records an unavailable repair instead of a weaker one", () => {
    const plan = planAutoReview({ workflow: "cascade", judge: ref("sonnet"), repair: undefined });
    expect(plan.slots.map((slot) => [slot.id, slot.state, slot.reason])).toEqual([
      ["judge", "planned", undefined],
      ["repair", "unavailable", "no_stronger_model"],
    ]);
    expect(reserve(plan, { slot: "repair" })).toEqual({
      type: "refused",
      reason: "slot_unavailable",
    });
  });
});

describe("reserveAutoReview", () => {
  it("charges one start and sets a deadline from reservation", () => {
    const result = reserve(cascade);
    const plan = reserved(result);
    expect(plan.starts).toBe(1);
    expect(result.type === "reserved" && result.slot).toMatchObject({
      state: "running",
      draftDigest: "draft-1",
      deadlineAt: "2026-12-15T12:01:30.000Z",
    });
  });

  it("replays an identical request and rejects a conflicting one without a charge", () => {
    const plan = reserved(reserve(cascade));
    expect(reserve(plan)).toMatchObject({ type: "replay" });
    expect(reserve(plan, { requestDigest: "request-2" })).toEqual({
      type: "refused",
      reason: "conflicting_request",
    });
    expect(plan.starts).toBe(1);
  });

  it("refuses oversized material before charging", () => {
    expect(reserve(cascade, { materialBytes: AUTO_REVIEW_MATERIAL_MAX_BYTES + 1 })).toEqual({
      type: "refused",
      reason: "material_too_large",
    });
  });

  it("refuses without a plan, an unknown slot, or a full cap", () => {
    expect(reserve(undefined)).toEqual({ type: "refused", reason: "no_plan" });
    expect(reserve(cascade, { slot: "correctness" })).toEqual({
      type: "refused",
      reason: "unknown_slot",
    });
    expect(reserve(cascade, { otherRunning: 4 })).toEqual({
      type: "refused",
      reason: "concurrency_limit",
    });
  });

  it("counts a running critic against the cap", () => {
    const one = reserved(reserve(critique, { slot: "correctness" }));
    expect(runningAutoReviewCount(one, now)).toBe(1);
    expect(
      reserve(one, { slot: "regression", requestDigest: "request-2", otherRunning: 3 }),
    ).toEqual({ type: "refused", reason: "concurrency_limit" });
  });

  it("binds both critics to the same draft bytes", () => {
    const one = reserved(reserve(critique, { slot: "correctness" }));
    expect(
      reserve(one, { slot: "regression", requestDigest: "request-2", draftDigest: "draft-2" }),
    ).toEqual({ type: "refused", reason: "draft_mismatch" });
    expect(reserved(reserve(one, { slot: "regression", requestDigest: "request-2" })).starts).toBe(
      2,
    );
  });

  it("admits a repair only after a rejection of the same draft", () => {
    const repair = { slot: "repair" as const, requestDigest: "request-2" };
    expect(reserve(reserved(reserve(cascade)), repair)).toEqual({
      type: "refused",
      reason: "repair_not_permitted",
    });
    expect(reserve(judged("accepted"), repair)).toEqual({
      type: "refused",
      reason: "repair_not_permitted",
    });
    expect(reserve(judged("rejected"), { ...repair, draftDigest: "draft-2" })).toEqual({
      type: "refused",
      reason: "draft_mismatch",
    });
    expect(reserved(reserve(judged("rejected"), repair)).starts).toBe(2);
  });

  it("never exceeds the budget", () => {
    const spent = { ...cascade, starts: cascade.maxStarts };
    expect(reserve(spent)).toEqual({ type: "refused", reason: "budget_exhausted" });
  });

  it("does not restart a timed-out slot", () => {
    const plan = reserved(reserve(cascade));
    expect(
      reserve(plan, { requestDigest: "request-2", now: now + AUTO_REVIEW_DEADLINE_MS }),
    ).toEqual({ type: "refused", reason: "conflicting_request" });
  });
});

describe("settleAutoReview", () => {
  const running = reserved(reserve(cascade));
  const result = { type: "result" as const, verdict: "accepted" as const, score: 4, findings: 0 };

  it("records the outcome once", () => {
    const first = settleAutoReview(running, {
      slot: "judge",
      requestDigest: "request-1",
      outcome: result,
      now: now + 5_000,
      runActive: true,
    });
    expect(first.accepted).toBe(true);
    expect(first.plan.slots[0]).toMatchObject({
      state: "completed",
      verdict: "accepted",
      score: 4,
    });
    const again = settleAutoReview(first.plan, {
      slot: "judge",
      requestDigest: "request-1",
      outcome: { type: "failed", reason: "provider_error" },
      now: now + 6_000,
      runActive: true,
    });
    expect(again.accepted).toBe(false);
    expect(again.plan).toBe(first.plan);
  });

  it("lets neither a late result nor a stopped turn revive a slot", () => {
    const late = settleAutoReview(running, {
      slot: "judge",
      requestDigest: "request-1",
      outcome: result,
      now: now + AUTO_REVIEW_DEADLINE_MS,
      runActive: true,
    });
    expect(late.accepted).toBe(false);
    expect(late.plan.slots[0]?.state).toBe("timed_out");

    const stopped = settleAutoReview(running, {
      slot: "judge",
      requestDigest: "request-1",
      outcome: result,
      now: now + 1_000,
      runActive: false,
    });
    expect(stopped.accepted).toBe(false);
    expect(stopped.plan.slots.map((slot) => [slot.id, slot.state, slot.reason])).toEqual([
      ["judge", "cancelled", "stopped"],
      ["repair", "skipped", "omitted"],
    ]);
  });
});

describe("mergeAutoReviewPlan", () => {
  it("never reopens, restarts or refunds a slot from an older copy", () => {
    const rejected = judged("rejected");
    const merged = mergeAutoReviewPlan(rejected, cascade);
    expect(merged.starts).toBe(1);
    expect(merged.slots.map((slot) => [slot.id, slot.state])).toEqual([
      ["judge", "completed"],
      ["repair", "planned"],
    ]);
    expect(mergeAutoReviewPlan(cascade, rejected)).toBe(rejected);
  });

  it("keeps the first settlement over a later closure", () => {
    const rejected = judged("rejected");
    const closed = settleAutoReviewPlan(reserved(reserve(cascade)), { now, turnEnded: true });
    expect(mergeAutoReviewPlan(rejected, closed).slots[0]).toMatchObject({
      state: "completed",
      verdict: "rejected",
    });
  });
});

describe("settleAutoReviewPlan", () => {
  it("shows omitted slots as skipped once the turn ends", () => {
    const plan = settleAutoReviewPlan(critique, { now, turnEnded: true });
    expect(plan.slots.map((slot) => slot.state)).toEqual(["skipped", "skipped"]);
    expect(plan.starts).toBe(0);
  });

  it("expires a running attempt from its persisted deadline after a restart", () => {
    const plan = reserved(reserve(critique, { slot: "correctness" }));
    const later = settleAutoReviewPlan(plan, {
      now: now + AUTO_REVIEW_DEADLINE_MS,
      turnEnded: false,
    });
    expect(later.slots[0]).toMatchObject({
      state: "timed_out",
      settledAt: plan.slots[0]?.deadlineAt,
    });
    expect(runningAutoReviewCount(later, now + AUTO_REVIEW_DEADLINE_MS)).toBe(0);
    expect(
      settleAutoReviewPlan(later, { now: now + AUTO_REVIEW_DEADLINE_MS, turnEnded: false }),
    ).toBe(later);
  });
});

describe("autoReviewVerdict", () => {
  const defect = { issue: "Off by one", evidence: "Loop ends at length" };
  it.each([
    [{ score: 4, evidence: "Matches the checks", defects: [] }, "accepted"],
    [{ score: 4, evidence: "Matches the checks", defects: [defect] }, "inconclusive"],
    [{ score: 4, evidence: " ", defects: [] }, "inconclusive"],
    [{ score: 2, evidence: "Fails", defects: [defect] }, "rejected"],
    [{ score: 1, evidence: "Fails", defects: [] }, "inconclusive"],
    [
      { score: 2, evidence: "Fails", defects: [defect, { issue: "Vague", evidence: "" }] },
      "inconclusive",
    ],
    [{ score: 0, evidence: "Not enough material", defects: [] }, "inconclusive"],
    [{ score: 6, evidence: "x", defects: [] }, "inconclusive"],
  ] as const)("%j is %s", (result, verdict) => {
    expect(autoReviewVerdict(result)).toBe(verdict);
  });
});
