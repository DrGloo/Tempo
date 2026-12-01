import { describe, expect, it } from "@effect/vitest";
import { makeUsageLimits } from "@drgloo/provider-core/server/usageLimits";

import { parseAntigravityUsage, scopeAntigravityUsageLimits } from "./antigravityUsageLimits.ts";

const checkedAt = "2026-12-01T18:00:00.000Z";

const usageJson = (groups: unknown) =>
  JSON.stringify({
    status: "SUCCESS",
    command: { data: { groups } },
  });

describe("parseAntigravityUsage", () => {
  it("maps weekly and 5h buckets to limits and group members", () => {
    const reading = parseAntigravityUsage(
      usageJson([
        {
          name: "Gemini Models",
          description:
            "Models within this group: Gemini 4 Neon, Gemini 4 Carbon (High), Gemini 4 Hydrogen",
          buckets: [
            {
              id: "gemini-weekly",
              window: "weekly",
              remaining_fraction: 1,
              reset_time: "2026-12-08T17:40:10Z",
            },
            {
              id: "gemini-5h",
              window: "5h",
              remaining_fraction: 0.91,
              reset_time: "2026-12-01T22:40:10Z",
            },
          ],
        },
        {
          name: "Claude and GPT models",
          description: "Models within this group: Claude Opus 5.5, Claude Sonnet 5.5",
          buckets: [
            {
              id: "3p-weekly",
              window: "weekly",
              remaining_fraction: 0.5,
              reset_time: "2026-12-03T02:00:15Z",
            },
            {
              id: "3p-5h",
              window: "5h",
              remaining_fraction: 1,
              reset_time: "1970-01-01T00:00:00Z",
            },
          ],
        },
      ]),
      checkedAt,
    );

    expect(reading.limits.unavailable).toBeUndefined();
    expect(reading.limits.windows).toEqual([
      {
        id: "3p-5h",
        kind: "session",
        label: "Claude and GPT models · 5-hour",
        usedPercent: 0,
        windowDurationMins: 300,
      },
      {
        id: "gemini-5h",
        kind: "session",
        label: "Gemini Models · 5-hour",
        usedPercent: 9,
        resetsAt: "2026-12-01T22:40:10.000Z",
        windowDurationMins: 300,
      },
      {
        id: "3p-weekly",
        kind: "weekly",
        label: "Claude and GPT models · Weekly",
        usedPercent: 50,
        resetsAt: "2026-12-03T02:00:15.000Z",
        windowDurationMins: 10_080,
      },
      {
        id: "gemini-weekly",
        kind: "weekly",
        label: "Gemini Models · Weekly",
        usedPercent: 0,
        resetsAt: "2026-12-08T17:40:10.000Z",
        windowDurationMins: 10_080,
      },
    ]);
    expect(reading.members.get("gemini-weekly")).toEqual([
      "gemini 4 neon",
      "gemini 4 carbon",
      "gemini 4 hydrogen",
    ]);
    expect(reading.members.get("3p-5h")).toEqual(["claude opus 5.5", "claude sonnet 5.5"]);
  });

  it("fails closed on non-SUCCESS, unreadable JSON, and empty groups", () => {
    expect(parseAntigravityUsage("not-json", checkedAt).limits.unavailable?.reason).toBe(
      "probeFailed",
    );
    expect(
      parseAntigravityUsage(
        JSON.stringify({ status: "ERROR", command: { data: { groups: [] } } }),
        checkedAt,
      ).limits.unavailable?.message,
    ).toMatch(/format Tempo does not read/);
    expect(
      parseAntigravityUsage(usageJson([{ name: " ", buckets: [] }]), checkedAt).limits.unavailable
        ?.message,
    ).toMatch(/did not return usable limits/);
  });

  it("skips duplicate ids and invents an id when the bucket omits one", () => {
    const reading = parseAntigravityUsage(
      usageJson([
        {
          name: "Gemini Models",
          buckets: [
            { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.8 },
            { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.1 },
            { window: "5h", remaining_fraction: 0.25 },
          ],
        },
      ]),
      checkedAt,
    );
    expect(
      Object.fromEntries(reading.limits.windows.map((window) => [window.id, window.usedPercent])),
    ).toEqual({
      "gemini-weekly": 20,
      "gemini-models-5h": 75,
    });
  });
});

describe("scopeAntigravityUsageLimits", () => {
  const limits = makeUsageLimits({
    checkedAt,
    windows: [
      {
        id: "gemini-weekly",
        kind: "weekly",
        label: "Gemini Models · Weekly",
        usedPercent: 10,
      },
      {
        id: "3p-weekly",
        kind: "weekly",
        label: "Claude and GPT models · Weekly",
        usedPercent: 40,
      },
    ],
  });
  const members = new Map([
    ["gemini-weekly", ["gemini 4 neon", "gemini 4 carbon"]],
    ["3p-weekly", ["claude sonnet 5.5"]],
  ]);

  it("maps group display names onto model slugs and leaves unknowns unscoped", () => {
    const scoped = scopeAntigravityUsageLimits(limits, members, [
      { slug: "gemini-4-neon", name: "Gemini 4 Neon (High)" },
      { slug: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
      { slug: "other", name: "Other Model" },
    ]);
    expect(
      Object.fromEntries(scoped.windows.map((window) => [window.id, window.modelIds])),
    ).toEqual({
      "gemini-weekly": ["gemini-4-neon"],
      "3p-weekly": ["claude-sonnet-5-5"],
    });
  });

  it("keeps windows unscoped before models or members are known", () => {
    expect(scopeAntigravityUsageLimits(limits, members, [])).toBe(limits);
    expect(scopeAntigravityUsageLimits(limits, new Map(), [{ slug: "x", name: "X" }])).toBe(limits);
  });
});
