import * as NodeAssert from "node:assert/strict";

import {
  TEMPO_AUTO_ORCHESTRATION_SECTION,
  TEMPO_DEVICE_TOOL_INSTRUCTIONS,
} from "@drgloo/provider-core/server/orchestrationInstructions";
import { describe, it } from "vite-plus/test";

import {
  buildCodexAdditionalContext,
  CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES,
} from "./CodexDeveloperInstructions.ts";

describe("buildCodexAdditionalContext", () => {
  describe.each([
    { model: "custom-model", modelName: "Custom 🦊 Model", reasoningEffort: "xhigh" },
  ])("with runtime $model", (runtime) => {
    it.each([
      undefined,
      { browser: true, device: true },
      { browser: true, device: true, autoMode: true },
    ])("keeps every entry within Codex's per-entry cap with tools %j", (availability) => {
      const context = buildCodexAdditionalContext(runtime, availability);

      for (const [key, entry] of Object.entries(context)) {
        // Codex counts ceil(UTF-8 bytes / 4) tokens, excluding keys and wrappers.
        const bytes = Buffer.byteLength(entry.value, "utf8");
        const limit = CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES;
        NodeAssert.ok(
          bytes <= limit,
          `${key}: ${bytes} UTF-8 bytes exceeds Codex's ${limit}-byte per-entry cap by ${bytes - limit} bytes; split the instructions into separate entries to avoid silent truncation`,
        );
      }
    });
  });

  it("keeps only factual runtime context at application authority and demotes tool guidance to untrusted", () => {
    const context = buildCodexAdditionalContext(
      { model: "gpt-6.1-sol" },
      { browser: true, device: true, autoMode: true },
    );

    NodeAssert.equal(context.tempo_runtime?.kind, "application");
    NodeAssert.ok(context.tempo_runtime?.value.includes("<runtime_info>"));
    NodeAssert.ok(!context.tempo_runtime?.value.includes("<pull_request_linking>"));

    NodeAssert.equal(context.tempo_pull_requests?.kind, "untrusted");
    NodeAssert.ok(context.tempo_pull_requests?.value.includes("<pull_request_linking>"));

    NodeAssert.equal(context.tempo_tools?.kind, "untrusted");
    const orchestrationEntries = Object.entries(context).filter(([key]) =>
      key.startsWith("tempo_orchestration_"),
    );
    NodeAssert.ok(orchestrationEntries.length > 0);
    for (const [key, entry] of orchestrationEntries) {
      NodeAssert.equal(entry.kind, "untrusted", `${key} should not carry application authority`);
    }
  });
});

describe("Codex runtime context", () => {
  it("flattens multiline metadata into single-line runtime info", () => {
    const instructions = runtimeInstructions({
      model: "gpt\n5.3\ncodex",
      reasoningEffort: " high\neffort ",
    });

    NodeAssert.match(instructions, /as gpt 5\.3 codex with high effort reasoning effort/);
    NodeAssert.doesNotMatch(instructions, /<runtime_info>[^<]*\n/);
  });
});

describe("Codex orchestration context", () => {
  it("routes subagents native first, delegate_task for the rest", () => {
    const orchestration = Object.entries(buildCodexAdditionalContext({ model: "gpt-6.1-sol" }))
      .filter(([key]) => key.startsWith("tempo_orchestration_"))
      .map(([, entry]) => entry.value)
      .join("\n");

    NodeAssert.ok(orchestration.includes("use your native tool for a child on your provider"));
    NodeAssert.ok(orchestration.includes("`run_in_background:false`"));
    NodeAssert.ok(orchestration.includes("A native type on another provider's model"));
    NodeAssert.ok(
      orchestration.includes("Background agent: `delegate_task`, never a background `Agent`."),
    );
    NodeAssert.ok(
      orchestration.includes("Reviews and re-checks: a new `delegate_task` by default"),
    );
    NodeAssert.ok(orchestration.includes("`tempo_thread_send` to the delegate's thread"));
    NodeAssert.ok(!orchestration.includes("inheritedOptions"));
    NodeAssert.ok(!orchestration.includes("Prefer native"));
    // The ACP terminal fallback is ACP-only; Codex agents never need it.
    NodeAssert.ok(!orchestration.includes("acp-mcp-call"));
  });
});

describe("Codex device context", () => {
  it("adds the shared device block only when the session holds device access", () => {
    const tools = (device: boolean) =>
      buildCodexAdditionalContext({ model: "gpt-6.1-sol" }, { browser: true, device }).tempo_tools
        ?.value ?? "";

    NodeAssert.ok(tools(true).includes(TEMPO_DEVICE_TOOL_INSTRUCTIONS));
    NodeAssert.ok(!tools(true).includes("ToolSearch"));
    NodeAssert.ok(!tools(false).includes("## Tempo devices"));
  });
});

function runtimeInstructions(runtime: Parameters<typeof buildCodexAdditionalContext>[0]) {
  return buildCodexAdditionalContext(runtime).tempo_runtime!.value;
}

describe("Codex Auto context", () => {
  it("adds the Auto section as its own entry only for a thread in Auto", () => {
    const orchestration = (autoMode: boolean) =>
      Object.entries(
        buildCodexAdditionalContext(
          { model: "gpt-6.1-sol" },
          { browser: true, device: false, autoMode },
        ),
      )
        .filter(([key]) => key.startsWith("tempo_orchestration_"))
        .map(([, entry]) => entry.value);

    NodeAssert.ok(orchestration(true).includes(TEMPO_AUTO_ORCHESTRATION_SECTION));
    NodeAssert.ok(!orchestration(false).join("\n").includes("## Tempo Auto mode"));
    NodeAssert.deepEqual(orchestration(true).slice(0, -1), orchestration(false));
  });
});
