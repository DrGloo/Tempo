import { NodeId, ProjectId, ThreadId } from "@drgloo/contracts/baseSchemas";
import { type OrchestrationV2AppThread } from "@drgloo/contracts/orchestrationV2";
import { ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { makeSubagentChildThread, subagentThreadTitle } from "./subagentProjection.ts";

describe("subagentThreadTitle", () => {
  it("clips a long prompt without splitting a surrogate pair", () => {
    const title = (prompt: string) =>
      subagentThreadTitle({ parentTitle: "Parent", prompt, ordinal: 1 });

    expect(title(`${"a".repeat(68)}😀 and more work.`)).toBe(`${"a".repeat(68)}...`);
    expect(title(`${"a".repeat(67)}😀 and more work.`)).toBe(`${"a".repeat(67)}😀...`);
  });
});

describe("makeSubagentChildThread", () => {
  it("starts a delegated or provider-native child of an Auto lead as a manual thread", () => {
    const leadId = ThreadId.make("thread:auto-lead");
    const now = DateTime.makeUnsafe("2026-11-25T00:00:00.000Z");
    const lead = {
      id: leadId,
      projectId: ProjectId.make("project:auto-lead"),
      title: "Auto lead",
      providerInstanceId: ProviderInstanceId.make("claudeAgent"),
      modelSelection: { instanceId: ProviderInstanceId.make("claudeAgent"), model: "opus" },
      modelRouting: { mode: "auto", policy: "quality" },
      lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: leadId },
      forkedFrom: null,
    } as unknown as OrchestrationV2AppThread;
    const childSelection = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-fast" };

    const child = makeSubagentChildThread({
      parentThread: lead,
      childThreadId: ThreadId.make("thread:auto-child"),
      parentNodeId: NodeId.make("node:auto-lead"),
      activeProviderThreadId: null,
      providerInstanceId: childSelection.instanceId,
      modelSelection: childSelection,
      title: "Child",
      now,
      createdBy: "agent",
      creationSource: "provider",
    });

    expect(child).not.toHaveProperty("modelRouting");
    expect(child.modelSelection).toEqual(childSelection);
    expect(child.lineage.relationshipToParent).toBe("subagent");
  });
});
