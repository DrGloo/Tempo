import { describe, expect, it } from "vite-plus/test";

import {
  TEMPO_MCP_TOOL_NAMES,
  resolveTempoMcpSummaryAction,
  resolveTempoMcpToolDefinition,
  resolveTempoMcpToolPresentation,
} from "./tempoMcpToolPresentation.ts";

describe("resolveTempoMcpToolPresentation", () => {
  it("recognizes every Tempo tool across provider prefixes and completion suffixes", () => {
    for (const tool of TEMPO_MCP_TOOL_NAMES) {
      const presentation = resolveTempoMcpToolPresentation(tool);
      for (const prefix of [
        "mcp__tempo__",
        "Tempo.",
        "tempo.",
        "tempo-direct.",
        "mcp__tempo_direct__",
        "tempo/",
        "tempo:",
        "mcp_tempo_",
        "Tempo ",
        "tempo · ",
      ]) {
        expect(resolveTempoMcpToolPresentation(`${prefix}${tool} completed`), tool).toEqual(
          presentation,
        );
      }
      expect(resolveTempoMcpToolPresentation(`mcp__another-server__${tool}`), tool).toBeNull();
    }
  });

  it("matches OpenCode 2's per-thread server names, whose thread ids hold underscores", () => {
    expect(
      resolveTempoMcpToolPresentation("tempo-thread_opencode2-adapter_delegate_task")?.displayName,
    ).toBe("Delegate a child task");
    expect(resolveTempoMcpToolPresentation("tempo-thread_opencode2-adapter_not_a_tool")).toBeNull();
  });
});

describe("resolveTempoMcpToolDefinition", () => {
  it("labels an action tool call as the action it ran", () => {
    expect(
      resolveTempoMcpToolDefinition("mcp__tempo__preview_act", { action: "type" })?.labels,
    ).toEqual(resolveTempoMcpToolDefinition("preview_type")?.labels);
    expect(
      resolveTempoMcpToolDefinition("tempo_thread_transfer", { action: "fork" })?.displayName,
    ).toBe(resolveTempoMcpToolDefinition("tempo_thread_fork")?.displayName);
    expect(resolveTempoMcpToolDefinition("preview_act", { action: "unknown" })?.labels[2]).toBe(
      "Used",
    );
  });
});

describe("resolveTempoMcpSummaryAction", () => {
  it("summarizes an action tool by the action each call ran", () => {
    expect(resolveTempoMcpSummaryAction("mcp__tempo__tempo_queue", { action: "list" })).toBe(
      "queue-list",
    );
    expect(resolveTempoMcpSummaryAction("tempo_queue", { action: "edit" })).toBe("queue-edit");
    expect(resolveTempoMcpSummaryAction("tempo_thread_transfer", { action: "status" })).toBe(
      "thread-transfers",
    );
    expect(resolveTempoMcpSummaryAction("tempo_thread_configure", {})).toBe("thread-configuration");
    expect(
      resolveTempoMcpSummaryAction("tempo_thread_configure", {
        toolName: "tempo_thread_configure",
        args: { modelSelection: { provider: "codex", model: "gpt-5" } },
      }),
    ).toBe("thread-configure");
    expect(resolveTempoMcpSummaryAction("schedule_task", { scheduledTaskId: "task-1" })).toBe(
      "schedule-update",
    );
    expect(resolveTempoMcpSummaryAction("delegate_task", { task: "x" })).toBe("delegate");
  });
});
