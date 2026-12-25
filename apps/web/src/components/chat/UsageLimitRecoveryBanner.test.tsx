import { RunId } from "@drgloo/contracts/baseSchemas";
import type { TimestampFormat } from "@drgloo/contracts/settings";
import { USAGE_LIMIT_RETRY_DELAYS_MS } from "@drgloo/shared/usageLimits";
import { describe, expect, it, vi } from "vite-plus/test";

import { usageLimitRecoveryBannerItem } from "./UsageLimitRecoveryBanner";

const stoppedAt = new Date(2026, 9, 20, 12, 0);

function bannerItem(resetAt: Date, timestampFormat: TimestampFormat = "24-hour") {
  return usageLimitRecoveryBannerItem({
    runId: RunId.make("run-1"),
    errorCode: null,
    resetAt: resetAt.toISOString(),
    stoppedAt: stoppedAt.toISOString(),
    settled: false,
    requestPending: false,
    snoozedUntil: null,
    recovery: null,
    isRetry: false,
    timestampFormat,
    onChange: async () => {},
  });
}

describe("usageLimitRecoveryBannerItem", () => {
  it.each([
    ["12-hour", "Resets 5:30 PM"],
    ["24-hour", "Resets 17:30"],
  ] as const)("formats a same-day reset with the %s setting", (timestampFormat, expected) => {
    using _now = vi.spyOn(Date, "now").mockReturnValue(stoppedAt.getTime());
    expect(bannerItem(new Date(2026, 9, 20, 17, 30), timestampFormat).description).toBe(expected);
  });

  it("names the day when the reset is tomorrow", () => {
    using _now = vi.spyOn(Date, "now").mockReturnValue(stoppedAt.getTime());
    expect(bannerItem(new Date(2026, 9, 21, 17, 30)).description).toBe("Resets tomorrow at 17:30");
  });

  it("uses past-tense copy after the reset time has passed", () => {
    const resetAt = new Date(2026, 9, 20, 15, 0);
    {
      using _before = vi
        .spyOn(Date, "now")
        .mockReturnValue(new Date(2026, 9, 20, 14, 57).getTime());
      expect(bannerItem(resetAt).description).toBe("Resets 15:00");
    }
    {
      using _after = vi.spyOn(Date, "now").mockReturnValue(new Date(2026, 9, 20, 15, 14).getTime());
      expect(bannerItem(resetAt).description).toBe("Reset 15:00");
    }
  });

  it("keeps Resumes copy until a later snooze wake time, then falls back to Reset", () => {
    const resetAt = new Date(2026, 9, 20, 15, 0);
    const snoozedUntil = new Date(2026, 9, 20, 16, 0);
    const runId = RunId.make("run-1");
    const makeScheduled = () =>
      usageLimitRecoveryBannerItem({
        runId,
        errorCode: null,
        resetAt: resetAt.toISOString(),
        stoppedAt: stoppedAt.toISOString(),
        settled: false,
        requestPending: false,
        snoozedUntil: snoozedUntil.toISOString(),
        isRetry: false,
        recovery: {
          runId,
          resetAt: resetAt.toISOString(),
          autoResume: true,
        },
        timestampFormat: "24-hour",
        onChange: async () => {},
      });
    {
      using _between = vi
        .spyOn(Date, "now")
        .mockReturnValue(new Date(2026, 9, 20, 15, 14).getTime());
      expect(makeScheduled().description).toBe("Resumes 16:00");
    }
    {
      using _afterSnooze = vi
        .spyOn(Date, "now")
        .mockReturnValue(new Date(2026, 9, 20, 16, 5).getTime());
      expect(makeScheduled().description).toBe("Reset 15:00");
    }
  });

  it("shows the retry time when a resume was refused with a reset that had passed", () => {
    using _now = vi.spyOn(Date, "now").mockReturnValue(new Date(2026, 9, 20, 12, 1).getTime());
    const resetAt = new Date(2026, 9, 20, 11, 55).toISOString();
    const runId = RunId.make("run-1");
    const item = usageLimitRecoveryBannerItem({
      runId,
      errorCode: null,
      resetAt,
      stoppedAt: stoppedAt.toISOString(),
      settled: false,
      requestPending: false,
      snoozedUntil: null,
      isRetry: false,
      recovery: {
        runId,
        resetAt,
        autoResume: true,
        retry: { attempt: 1, at: new Date(2026, 9, 20, 12, 2).toISOString() },
      },
      timestampFormat: "24-hour",
      onChange: async () => {},
    });
    expect(item.description).toBe("Resumes 12:02");
    expect(item.actions).not.toBeNull();
  });

  // Cancelling a pending retry, or Stop, leaves an attempt within the limit.
  it.each([
    [
      "retries ran out",
      USAGE_LIMIT_RETRY_DELAYS_MS.length + 1,
      "Auto-resume stopped: still limited after retrying",
    ],
    ["the user cancelled a retry", 1, "Reset 11:55"],
  ])("keeps its actions once %s", (_case, attempt, description) => {
    using _now = vi.spyOn(Date, "now").mockReturnValue(new Date(2026, 9, 20, 12, 30).getTime());
    const resetAt = new Date(2026, 9, 20, 11, 55).toISOString();
    const runId = RunId.make("run-1");
    const item = usageLimitRecoveryBannerItem({
      runId,
      errorCode: null,
      resetAt,
      stoppedAt: stoppedAt.toISOString(),
      settled: false,
      requestPending: false,
      snoozedUntil: null,
      isRetry: false,
      recovery: {
        runId,
        resetAt,
        autoResume: false,
        retry: { attempt, at: stoppedAt.toISOString() },
      },
      timestampFormat: "24-hour",
      onChange: async () => {},
    });
    expect(item.description).toBe(description);
    expect(item.actions).not.toBeNull();
  });
});
