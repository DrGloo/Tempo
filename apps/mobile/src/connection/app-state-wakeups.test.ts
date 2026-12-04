import { describe, expect, it } from "@effect/vitest";
import { afterEach, vi } from "vite-plus/test";

import {
  createMobileAppStateWakeupTracker,
  mobileApplicationActiveWakeup,
} from "./app-state-wakeups";

afterEach(() => {
  delete (globalThis as { __tempoPerfProbe?: unknown }).__tempoPerfProbe;
});

describe("mobileApplicationActiveWakeup", () => {
  it.each([
    ["inactive without background", null, 5_000, null],
    ["background just under 10 s", 0, 9_999, "application-active-probe"],
    ["background of 10 s or more", 0, 10_000, "application-active-long"],
  ] as const)("%s", (_case, backgroundedAtMs, activeAtMs, expected) => {
    expect(mobileApplicationActiveWakeup(backgroundedAtMs, activeAtMs)).toBe(expected);
  });
});

describe("createMobileAppStateWakeupTracker", () => {
  it("emits app:background and app:active perf marks and delivers prompt wakeups", () => {
    const marks: Array<string> = [];
    (globalThis as { __tempoPerfProbe?: { mark: (name: string) => void } }).__tempoPerfProbe = {
      mark: (name) => marks.push(name),
    };
    const onBackground = vi.fn();
    const onWakeup = vi.fn();
    let nowMs = 1_000;
    const tracker = createMobileAppStateWakeupTracker({
      initialState: "active",
      now: () => nowMs,
      onBackground,
      onWakeup,
    });

    tracker.handleAppStateChange("inactive");
    tracker.handleAppStateChange("active");
    expect(onBackground).not.toHaveBeenCalled();
    expect(onWakeup).not.toHaveBeenCalled();
    expect(marks).toEqual(["app:active"]);

    tracker.handleAppStateChange("background");
    expect(onBackground).toHaveBeenCalledOnce();
    nowMs += 2_500;
    tracker.handleAppStateChange("active");
    expect(onWakeup).toHaveBeenLastCalledWith("application-active-probe");

    tracker.handleAppStateChange("background");
    nowMs += 15_000;
    tracker.handleAppStateChange("active");
    expect(onWakeup).toHaveBeenLastCalledWith("application-active-long");
    expect(marks).toEqual([
      "app:active",
      "app:background",
      "app:active",
      "wakeup:application-active-probe",
      "app:background",
      "app:active",
      "wakeup:application-active-long",
    ]);
  });
});
