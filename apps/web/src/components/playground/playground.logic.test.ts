import { mergeEntries } from "@drgloo/client-runtime/state/playground";
import { describe, expect, it } from "vite-plus/test";

import {
  clampTurnLimit,
  defaultTurnLimit,
  planTurns,
  playgroundActions,
  turnLimitBounds,
} from "./playground.logic";

describe("playground rotation preview", () => {
  it("rotates in roster order and reserves the last slot for the first seat's report", () => {
    expect(planTurns(2, 5).map((turn) => [turn.seatIndex, turn.kind])).toEqual([
      [0, "work"],
      [1, "work"],
      [0, "work"],
      [1, "work"],
      [0, "synthesis"],
    ]);
  });

  it("defaults to two rounds plus a report within the room's bounds", () => {
    expect(defaultTurnLimit(2)).toBe(5);
    expect(defaultTurnLimit(4)).toBe(9);
    expect(clampTurnLimit(1, 3)).toBe(turnLimitBounds(3).min);
    expect(clampTurnLimit(99, 3)).toBe(20);
  });
});

describe("playground room state", () => {
  it("keeps entries unique and ordered when a refresh overlaps", () => {
    const entry = (seq: number) => ({ seq, seatId: null, text: String(seq), createdAt: "" });
    expect(mergeEntries([entry(1), entry(3)], [entry(2), entry(3)]).map((e) => e.seq)).toEqual([
      1, 2, 3,
    ]);
  });

  it("offers resume only while paused and no controls once closed", () => {
    expect(playgroundActions({ status: "paused", reason: null }).resume).toBe(true);
    expect(playgroundActions({ status: "running", reason: null }).resume).toBe(false);
    expect(playgroundActions({ status: "completed", reason: null }).stop).toBe(false);
  });
});
