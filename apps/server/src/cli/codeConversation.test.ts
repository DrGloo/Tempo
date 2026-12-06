import type { OrchestrationV2ThreadProjection, ServerProvider } from "@drgloo/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  applyModelOption,
  describeAttachment,
  modelOptionChoices,
  planDispatchMode,
  planQueueAction,
  resolveAttachPath,
} from "./codeConversation.ts";
import { parseConversationCommand } from "./tui/conversation.ts";

const projection = (turns: Record<string, boolean>, extra: Record<string, unknown> = {}) =>
  ({
    thread: { id: "t", activeProviderThreadId: null, archivedAt: null, deletedAt: null },
    runs: [
      {
        id: "active",
        status: "running",
        activeAttemptId: "a1",
        userMessageId: "m0",
        providerThreadId: null,
        ordinal: 1,
      },
      { id: "q1", status: "queued", userMessageId: "m1", ordinal: 2 },
      { id: "q2", status: "queued", userMessageId: "m2", ordinal: 3 },
    ],
    messages: [],
    providerThreads: [],
    providerSessions: [{ id: "s", status: "ready", capabilities: { turns } }],
    providerTurns: [{ runAttemptId: "a1", status: "running" }],
    turnItems: [],
    visibleTurnItems: [],
    ...extra,
  }) as unknown as OrchestrationV2ThreadProjection;

const steerable = projection({ supportsActiveSteering: true });
const queueOnly = projection({
  supportsActiveSteering: false,
  supportsInterrupt: false,
  supportsSteeringByInterruptRestart: false,
});

describe("follow-up delivery", () => {
  it("steers by default, queues with the alternate key, and never steers unsupported turns", () => {
    const plan = (target: OrchestrationV2ThreadProjection, alternate: boolean, running = true) =>
      planDispatchMode({ projection: target, running, alternate });
    expect(plan(steerable, false)).toBe("steer");
    expect(plan(steerable, true)).toBe("queue");
    expect(plan(queueOnly, false)).toBe("queue");
    expect(plan(queueOnly, true)).toBe("queue");
    expect(plan(steerable, true, false)).toBe("auto");
  });

  it("promotes the first queued message and cancels the last", () => {
    expect(planQueueAction(steerable, "promote")).toEqual({
      type: "queued-message.promote-to-steer",
      queuedRunId: "q1",
      targetRunId: "active",
    });
    expect(planQueueAction(steerable, "cancel")).toEqual({
      type: "queued-run.cancel",
      runId: "q2",
    });
    expect(planQueueAction(steerable, "cancel", 3)).toHaveProperty("error");
    expect(planQueueAction(queueOnly, "promote")).toHaveProperty("error");
  });
});

describe("attachments", () => {
  it("resolves quoted, escaped and home paths", () => {
    expect(resolveAttachPath("'a b.png'", "/work", "/home/u")).toBe("/work/a b.png");
    expect(resolveAttachPath("a\\ b.png", "/work", "/home/u")).toBe("/work/a b.png");
    expect(resolveAttachPath("~/x", "/work", "/home/u")).toBe("/home/u/x");
  });

  it("classifies by type and enforces the shared limits", () => {
    expect(describeAttachment({ path: "/a.png", sizeBytes: 5 }, [])).toMatchObject({
      type: "image",
      mimeType: "image/png",
    });
    expect(describeAttachment({ path: "/a.svg", sizeBytes: 5 }, [])).toMatchObject({
      type: "file",
    });
    expect(describeAttachment({ path: "/a.png", sizeBytes: 11 * 1024 * 1024 }, [])).toHaveProperty(
      "error",
    );
    expect(describeAttachment({ path: "/a.txt", sizeBytes: 0 }, [])).toHaveProperty("error");
  });
});

describe("model options", () => {
  const providers = [
    {
      instanceId: "codex",
      models: [
        {
          slug: "m",
          capabilities: {
            optionDescriptors: [
              {
                id: "reasoningEffort",
                label: "Reasoning",
                type: "select",
                options: [
                  { id: "low", label: "Low", isDefault: true },
                  { id: "high", label: "High" },
                ],
              },
              { id: "fastMode", label: "Fast", type: "boolean" },
            ],
          },
        },
      ],
    },
  ] as unknown as ReadonlyArray<ServerProvider>;
  const selection = { instanceId: "codex", model: "m" } as never;

  it("lists effort values and builds the new selection", () => {
    const choices = modelOptionChoices(providers, selection, true);
    expect(choices.map((choice) => [choice.value, choice.active])).toEqual([
      ["low", true],
      ["high", false],
    ]);
    expect(applyModelOption(providers, selection, choices[1]!).options).toContainEqual({
      id: "reasoningEffort",
      value: "high",
    });
  });
});

describe("conversation commands", () => {
  it("parses its own commands and leaves the rest to the shared parser", () => {
    expect(parseConversationCommand("/attach a b.txt")).toEqual({
      type: "attach",
      path: "a b.txt",
    });
    expect(parseConversationCommand("/promote 2")).toEqual({ type: "promote", position: 2 });
    expect(parseConversationCommand("/queue")).toHaveProperty("type", "invalid");
    expect(parseConversationCommand("/threads")).toBeUndefined();
  });
});
