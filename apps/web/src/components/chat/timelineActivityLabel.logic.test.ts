import { describe, expect, it } from "vite-plus/test";

import {
  THINKING_DELAY_MS,
  MIN_LABEL_MS,
  nextActivity,
  type IncomingActivity,
} from "./timelineActivityLabel.logic";

const incoming = (
  activityId: string,
  expired: boolean,
  options: Partial<IncomingActivity<string>> = {},
): IncomingActivity<string> => ({
  threadKey: "threadKey",
  groupId: "groupe",
  activityId,
  content: activityId,
  thinking: false,
  turnStarted: false,
  expired,
  ...options,
});
const thinking = (expired: boolean, options: Partial<IncomingActivity<string>> = {}) =>
  incoming("thinking", expired, { thinking: true, groupId: "aucun", ...options });
const initial = nextActivity(null, incoming("lire", false), () => 0);

describe("nextActivity", () => {
  it("holds a tool for its minimum duration", () => {
    expect(initial.deadline).toBe(MIN_LABEL_MS);
    expect(nextActivity(initial, incoming("chercher", false), () => 200)).toBe(initial);
  });

  it("switches directly to the latest activity", () => {
    const next = nextActivity(initial, incoming("modifier", true), () => 1_000);
    expect(next).toMatchObject({
      activityId: "modifier",
      previous: { activityId: "lire" },
      deadline: 2_000,
    });
    expect(nextActivity(next, incoming("modifier", true), () => 2_000).previous).toBeNull();
  });

  it("updates the same tool without restarting its timer", () => {
    const finished = { ...incoming("lire", false), content: "lu" };
    const after = nextActivity(initial, finished, () => 200);
    expect(after).toEqual({ ...initial, content: "lu" });
    expect(nextActivity(after, finished, () => 300)).toBe(after);
  });

  it("delays thinking after a completed tool", () => {
    const after = (expired: boolean) => thinking(expired, { groupId: "groupe" });
    const extended = nextActivity(initial, after(true), () => 5_000);
    expect(extended).toMatchObject({ activityId: "lire", deadline: 5_000 + THINKING_DELAY_MS });
    expect(nextActivity(extended, after(false), () => 5_500)).toBe(extended);
    expect(nextActivity(extended, after(true), () => 6_000).activityId).toBe("thinking");
  });

  it("cancels the delay for a new tool", () => {
    const extended = nextActivity(initial, thinking(true, { groupId: "groupe" }), () => 5_000);
    const released = nextActivity(extended, incoming("chercher", false), () => 5_200);
    expect(released).toMatchObject({ activityId: "lire", deadline: MIN_LABEL_MS });
    expect(nextActivity(released, incoming("chercher", true), () => 5_200).activityId).toBe(
      "chercher",
    );
  });

  it("releases a tool that moved to history", () => {
    const other = nextActivity(
      initial,
      incoming("chercher", false, { groupId: "other" }),
      () => 200,
    );
    expect(other.activityId).toBe("chercher");
  });

  it("skips brief thinking between tools", () => {
    const waiting = nextActivity(initial, thinking(false), () => 200);
    expect(waiting).toMatchObject({ content: null, deadline: 200 + THINKING_DELAY_MS });
    expect(nextActivity(waiting, thinking(false), () => 400)).toBe(waiting);
    expect(nextActivity(waiting, incoming("chercher", false), () => 400).activityId).toBe(
      "chercher",
    );
    expect(nextActivity(waiting, thinking(true), () => 1_200).activityId).toBe("thinking");
  });

  it("shows thinking immediately at turn start", () => {
    const premiere = nextActivity(null, thinking(false, { turnStarted: true }), () => 0);
    expect(premiere.activityId).toBe("thinking");
    expect(nextActivity(premiere, incoming("lire", false), () => 200)).toBe(premiere);
    expect(nextActivity(premiere, incoming("lire", true), () => 1_000).activityId).toBe("lire");
  });

  it("resets on thread change", () => {
    const other = nextActivity(
      initial,
      incoming("chercher", false, { threadKey: "other" }),
      () => 200,
    );
    expect(other).toMatchObject({ activityId: "chercher", previous: null });
  });
});
