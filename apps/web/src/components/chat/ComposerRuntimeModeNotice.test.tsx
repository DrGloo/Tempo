import { describe, expect, it, vi } from "vite-plus/test";

import { runtimeModeKeptBannerItem } from "./ComposerRuntimeModeNotice";

function projection(input: { readonly running: boolean; readonly switchesInSession: boolean }) {
  return {
    runs: [
      {
        id: "run",
        status: input.running ? "running" : "completed",
        ordinal: 1,
        activeAttemptId: "attempt",
      },
    ],
    attempts: [
      { id: "attempt", startedModes: { runtimeMode: "full-access", interactionMode: "default" } },
    ],
    providerSessions: [
      {
        id: "session",
        status: "running",
        capabilities: {
          sessions: { supportsRuntimeModeSwitchInSession: input.switchesInSession },
        },
      },
    ],
  } as never;
}

describe("runtimeModeKeptBannerItem", () => {
  it.each([
    // Codex keeps its session, and the running turn keeps the policy it started with.
    ["Codex, which switches in session", true],
    ["Claude, which does not", false],
  ])("tells a narrowed pick during a running %s turn when it applies", (_label, switches) => {
    const item = runtimeModeKeptBannerItem({
      projection: projection({ running: true, switchesInSession: switches }),
      threadRuntimeMode: "approval-required",
      onStopTurn: vi.fn(),
    });

    expect(item).toMatchObject({
      id: "runtime-mode-kept",
      title: "This turn started in Full access.",
      description: "Supervised applies fully from the next turn.",
    });
    expect(item?.actions).toBeDefined();
  });

  it("shows nothing when no turn runs", () => {
    expect(
      runtimeModeKeptBannerItem({
        projection: projection({ running: false, switchesInSession: false }),
        threadRuntimeMode: "approval-required",
        onStopTurn: vi.fn(),
      }),
    ).toBeNull();
  });

  it("shows nothing while the turn already runs under the thread's mode", () => {
    expect(
      runtimeModeKeptBannerItem({
        projection: projection({ running: true, switchesInSession: false }),
        threadRuntimeMode: "full-access",
        onStopTurn: vi.fn(),
      }),
    ).toBeNull();
  });

  it("offers no Stop turn to a viewer who cannot stop it", () => {
    const item = runtimeModeKeptBannerItem({
      projection: projection({ running: true, switchesInSession: false }),
      threadRuntimeMode: "approval-required",
      onStopTurn: null,
    });
    expect(item).not.toBeNull();
    expect(item?.actions).toBeUndefined();
  });
});
