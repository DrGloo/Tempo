import { it } from "@effect/vitest";
import type {
  OrchestrationV2ShellSnapshot,
  OrchestrationV2ThreadShell,
  ProjectId,
  ThreadId,
} from "@drgloo/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect } from "vite-plus/test";

import {
  applyShellItem,
  buildBrowserRows,
  type ShellSnapshot,
  threadListStatus,
} from "./codeThreads.ts";

const at = (iso: string) => DateTime.makeUnsafe(iso);

const shell = (
  id: string,
  overrides: Partial<Record<keyof OrchestrationV2ThreadShell, unknown>> = {},
) =>
  ({
    id: id as ThreadId,
    projectId: "p1" as ProjectId,
    title: id,
    providerInstanceId: "codex",
    modelSelection: { instanceId: "codex", model: "m" },
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: id },
    forkedFrom: null,
    latestRunId: null,
    activeRunId: null,
    status: "idle",
    pendingRuntimeRequest: null,
    pendingBackgroundTasks: [],
    latestUserMessageAt: null,
    branch: null,
    createdAt: at("2026-01-01T00:00:00Z"),
    updatedAt: at("2026-01-01T00:00:00Z"),
    archivedAt: null,
    deletedAt: null,
    settledAt: null,
    ...overrides,
  }) as unknown as OrchestrationV2ThreadShell;

const completed = {
  latestRunId: "r1",
  latestRunCompletedAt: at("2026-01-02T00:00:00Z"),
};

const snapshot = (threads: ReadonlyArray<OrchestrationV2ThreadShell>) =>
  ({
    projects: [
      { id: "p1", title: "Alpha" },
      { id: "p2", title: "Beta" },
    ],
    threads,
  }) as unknown as OrchestrationV2ShellSnapshot;

const keys = (query: string, threads: ReadonlyArray<OrchestrationV2ThreadShell>) =>
  buildBrowserRows(snapshot(threads), query).map((row) => row.key);

describe("thread browser rows", () => {
  it("groups by project, newest first, hiding archived and subagent threads", () => {
    expect(
      keys("", [
        shell("old"),
        shell("new", { updatedAt: at("2026-02-01T00:00:00Z") }),
        shell("gone", { archivedAt: at("2026-01-03T00:00:00Z") }),
        shell("child", {
          lineage: { parentThreadId: "old", relationshipToParent: "subagent" },
        }),
      ]),
    ).toEqual(["p:p1", "t:new", "t:old", "p:p2"]);
  });

  it("searches titles and project names", () => {
    expect(keys("need", [shell("needle"), shell("hay")])).toEqual(["p:p1", "t:needle"]);
    expect(keys("beta", [shell("needle")])).toEqual(["p:p2"]);
  });

  it("derives the sidebar's status precedence", () => {
    const request = { kind: "command", createdAt: at("2026-01-01T00:00:00Z") };
    expect(
      threadListStatus(shell("a", { status: "running", pendingRuntimeRequest: request })),
    ).toBe("approval");
    expect(threadListStatus(shell("a", { status: "running", latestRunId: "r1" }))).toBe("running");
    expect(
      threadListStatus(shell("a", { ...completed, lastVisitedAt: at("2026-01-01T00:00:00Z") })),
    ).toBe("unread");
    expect(
      threadListStatus(shell("a", { ...completed, lastVisitedAt: at("2026-01-03T00:00:00Z") })),
    ).toBe("idle");
  });

  it("shows a hidden subagent's request on its parent", () => {
    const rows = buildBrowserRows(
      snapshot([
        shell("parent"),
        shell("child", {
          lineage: { parentThreadId: "parent", relationshipToParent: "subagent" },
          pendingRuntimeRequest: { kind: "user_input" },
        }),
      ]),
      "",
    );
    expect(rows[1]).toMatchObject({ key: "t:parent", status: "input" });
  });
});

describe("shell stream", () => {
  it("keeps the thread list when a project-only refresh arrives", () => {
    const current = {
      snapshotSequence: 1,
      projects: [],
      threads: [{ id: "kept" }],
      archivedThreads: [],
    } as unknown as ShellSnapshot;

    const applied = applyShellItem(current, {
      kind: "snapshot",
      snapshot: { ...current, threads: [] },
      resolvedRepositoryIdentityRoots: [],
    });

    expect(applied.snapshot?.threads).toEqual(current.threads);
  });
});
