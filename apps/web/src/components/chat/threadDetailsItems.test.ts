import { describe, expect, it } from "vite-plus/test";

import {
  moveThreadDetailsBlock,
  resolveThreadDetailsOrder,
  resolveThreadDetailsVisibility,
  THREAD_DETAILS_ITEMS,
} from "./threadDetailsItems";

describe("thread details items", () => {
  it.each([
    { legacy: true, items: { usage: false }, usage: false, context: true },
    { legacy: false, items: { usage: true, retired: false }, usage: true, context: false },
  ])("resolves Usage and Context from overrides and the retired Labs flag: %o", (row) => {
    const visibility = resolveThreadDetailsVisibility({
      threadDetailsItems: row.items,
      threadDetailsUsageEnabled: row.legacy,
    });
    expect(visibility.usage).toBe(row.usage);
    expect(visibility.context).toBe(row.context);
    expect(visibility.servers).toBe(true);
  });

  it("orders blocks from the saved list, keeping unknown ids out and missing ones near their default neighbor", () => {
    expect(
      resolveThreadDetailsOrder({
        threadDetailsOrder: ["lineage", "retired", "environment", "branch", "lineage"],
      }),
    ).toEqual([
      "lineage",
      "environment",
      "openIn",
      "scripts",
      "branch",
      "gitActions",
      "changes",
      "servers",
      "automations",
      "sideChats",
      "tasks",
      "usage",
      "context",
      "machineLoad",
    ]);
  });

  it("saves an order equal to the default as empty", () => {
    const order = resolveThreadDetailsOrder({ threadDetailsOrder: [] });
    expect(order).toEqual(THREAD_DETAILS_ITEMS.map((item) => item.id));
    const moved = moveThreadDetailsBlock(order, "usage", "environment");
    expect(moved[0]).toBe("usage");
    expect(
      moveThreadDetailsBlock(
        resolveThreadDetailsOrder({ threadDetailsOrder: moved }),
        "usage",
        "context",
      ),
    ).toEqual([]);
    expect(moveThreadDetailsBlock(order, "environment", "openIn").slice(0, 2)).toEqual([
      "openIn",
      "environment",
    ]);
  });
});
