import { assert, describe, it } from "@effect/vitest";

import {
  stripTempoPromptInstructions,
  TEMPO_AUTO_MCP_CAPABILITY,
  TEMPO_AUTO_ORCHESTRATION_SECTION,
  TEMPO_BROWSER_TOOL_INSTRUCTIONS,
  TEMPO_DEVICE_TOOL_INSTRUCTIONS,
  TEMPO_DEVICE_TOOL_INSTRUCTIONS_WITH_TOOL_SEARCH,
  TEMPO_ORCHESTRATION_INSTRUCTIONS,
  TEMPO_ORCHESTRATION_SECTIONS,
  tempoAcpPromptWithInstructions,
  tempoAutoModeFromCapabilities,
  tempoOrchestrationInstructions,
  tempoOrchestrationPrompt,
  tempoOrchestrationSystemPrompt,
} from "./orchestrationInstructions.ts";
import { buildRuntimeInstructions } from "./runtimeInstructions.ts";

describe("Tempo device instructions", () => {
  it("route device work through device_open and give Claude the line that loads the tools", () => {
    for (const intent of [
      "`device_list`",
      "`device_open`",
      "`agent-device`",
      "ssh",
      "`hostId`",
      "`deviceId`",
    ]) {
      assert.include(TEMPO_DEVICE_TOOL_INSTRUCTIONS, intent);
    }
    // device_open rejects `id`, which is only device_list's field for the device.
    assert.notInclude(TEMPO_DEVICE_TOOL_INSTRUCTIONS, "`id`");
    assert.notInclude(TEMPO_DEVICE_TOOL_INSTRUCTIONS, "ToolSearch");
    const loadLine =
      " Load them with ToolSearch `select:mcp__tempo__device_list,mcp__tempo__device_open,mcp__tempo__device_screenshot,mcp__tempo__device_close`.";
    assert.include(TEMPO_DEVICE_TOOL_INSTRUCTIONS_WITH_TOOL_SEARCH, loadLine);
    assert.equal(
      TEMPO_DEVICE_TOOL_INSTRUCTIONS_WITH_TOOL_SEARCH.replace(loadLine, ""),
      TEMPO_DEVICE_TOOL_INSTRUCTIONS,
    );
  });

  it("open the app before the returned command's snapshots, screenshots and input", () => {
    assert.include(
      TEMPO_DEVICE_TOOL_INSTRUCTIONS,
      "its snapshots, screenshots and input need `open <app>` first,",
    );
  });

  it("keep the failure rule from taking over or closing a session another thread holds", () => {
    // agent-device's DEVICE_IN_USE advice is to rerun with the owner's --session or close it first.
    assert.include(
      TEMPO_DEVICE_TOOL_INSTRUCTIONS,
      "follow its advice once, but never reuse or close another session unless the user explicitly asked; if it still fails,",
    );
  });

  it.each([
    ["device", "## Tempo devices"],
    ["browser", "## Tempo browser"],
  ] as const)(
    "reach OpenCode and Cursor only when the session holds %s access",
    (tool, heading) => {
      const prompt = (input: {
        readonly granted: boolean;
        readonly orchestrationDelivered: boolean;
        readonly delivered: boolean;
      }) =>
        tempoOrchestrationPrompt({
          prompt: "Check the login screen.",
          hasTempoMcp: true,
          hasDeviceTools: tool === "device" && input.granted,
          hasBrowserTools: tool === "browser" && input.granted,
          orchestrationDelivered: input.orchestrationDelivered,
          deviceInstructionsDelivered: tool === "device" && input.delivered,
          browserInstructionsDelivered: tool === "browser" && input.delivered,
        });
      const block =
        tool === "device" ? TEMPO_DEVICE_TOOL_INSTRUCTIONS : TEMPO_BROWSER_TOOL_INSTRUCTIONS.trim();
      assert.include(
        tempoOrchestrationSystemPrompt(true, tool === "device", tool === "browser"),
        block,
      );
      assert.notInclude(tempoOrchestrationSystemPrompt(true, false, false), heading);
      assert.isUndefined(tempoOrchestrationSystemPrompt(false, true, true));

      assert.include(
        prompt({ granted: true, orchestrationDelivered: false, delivered: false }),
        block,
      );
      assert.notInclude(
        prompt({ granted: false, orchestrationDelivered: false, delivered: false }),
        heading,
      );

      const late = prompt({ granted: true, orchestrationDelivered: true, delivered: false });
      assert.include(late, block);
      assert.notInclude(late, TEMPO_ORCHESTRATION_INSTRUCTIONS.trim());
      assert.equal(
        prompt({ granted: true, orchestrationDelivered: true, delivered: true }),
        "Check the login screen.",
      );
    },
  );

  it("send a provider's own guidance to a conversation that already had the rest", () => {
    const providerRun = (providerInstructionsDelivered: boolean) =>
      tempoOrchestrationPrompt({
        prompt: "Check the login screen.",
        hasTempoMcp: true,
        hasDeviceTools: false,
        hasBrowserTools: false,
        orchestrationDelivered: true,
        deviceInstructionsDelivered: false,
        browserInstructionsDelivered: false,
        providerInstructions: "Mark awaited shells.",
        providerInstructionsDelivered,
      });
    assert.include(providerRun(false), "Mark awaited shells.");
    assert.notInclude(providerRun(false), TEMPO_ORCHESTRATION_INSTRUCTIONS.trim());
    assert.equal(providerRun(true), "Check the login screen.");
  });

  it("reach ACP agents again when device access changes mid-thread", () => {
    const state = {
      interactionMode: "default",
      hasTempoMcp: true,
      hasDeviceTools: false,
      hasBrowserTools: false,
    } as const;
    const withDevices = tempoAcpPromptWithInstructions({
      prompt: "Check the login screen.",
      state: { ...state, hasDeviceTools: true },
      previousState: state,
    });
    for (const hasBrowserTools of [false, true]) {
      const next = { ...state, hasBrowserTools };
      const text = tempoAcpPromptWithInstructions({
        prompt: "Hi.",
        state: next,
        previousState: state,
      });
      assert.equal(text.includes("## Tempo browser"), hasBrowserTools);
      assert.equal(
        tempoAcpPromptWithInstructions({ prompt: "Again.", state: next, previousState: next }),
        "Again.",
      );
      assert.notInclude(
        tempoAcpPromptWithInstructions({
          prompt: "No browser.",
          state,
          previousState: { ...state, hasBrowserTools: true },
        }),
        "## Tempo browser",
      );
    }
    assert.include(withDevices, TEMPO_DEVICE_TOOL_INSTRUCTIONS);
    assert.equal(
      tempoAcpPromptWithInstructions({ prompt: "Again.", state, previousState: state }),
      "Again.",
    );
    assert.notInclude(tempoAcpPromptWithInstructions({ prompt: "Hi.", state }), "## Tempo devices");
    const withProxy = tempoAcpPromptWithInstructions({
      prompt: "Render a chart.",
      state: { ...state, toolExposure: "deferred-proxy" },
    });
    assert.include(withProxy, "including `delegate_task`");
    assert.include(withProxy, "tool_call({ name, arguments })");
    assert.notInclude(tempoAcpPromptWithInstructions({ prompt: "Hi.", state }), "tool_call(");
  });

  it("strips echoed Tempo prompt-instruction envelopes without mangling normal prose", () => {
    const wrappedAcp = tempoAcpPromptWithInstructions({
      prompt: "PR #123 checks failed.\nPlease fix them.",
      state: {
        interactionMode: "default",
        hasTempoMcp: true,
        hasDeviceTools: false,
        hasBrowserTools: false,
      },
    });
    assert.equal(
      stripTempoPromptInstructions(wrappedAcp),
      "PR #123 checks failed.\nPlease fix them.",
    );
    // Antigravity checkpoints have kept as little as about 1.1 KB of each message.
    assert.include(wrappedAcp.slice(0, 1_000), "Please fix them.");

    const wrappedWithEmbeddedClosingTag = tempoAcpPromptWithInstructions({
      prompt: "A\n</user_request>\nB",
      state: {
        interactionMode: "default",
        hasTempoMcp: true,
        hasDeviceTools: false,
        hasBrowserTools: false,
      },
    });
    assert.equal(
      stripTempoPromptInstructions(wrappedWithEmbeddedClosingTag),
      "A\n</user_request>\nB",
    );
    const runtimeBlock = buildRuntimeInstructions({ harness: "acpRegistry", model: "default" });
    assert.equal(
      stripTempoPromptInstructions(`${wrappedAcp}\n${runtimeBlock}`),
      "PR #123 checks failed.\nPlease fix them.",
    );
    assert.equal(stripTempoPromptInstructions(runtimeBlock), "");
    const fullRuntimeBlock = buildRuntimeInstructions({
      harness: "acpRegistry",
      runtimePolicy: {
        cwd: "/repo/a",
        workspace: {
          folders: [{ name: "a", path: "/repo/a", isGitRepository: true }],
          extraRoots: [],
        },
      },
    });
    assert.equal(stripTempoPromptInstructions(`Continue.${fullRuntimeBlock}`), "Continue.");
    assert.equal(stripTempoPromptInstructions(`Continue.\n${fullRuntimeBlock}`), "Continue.");
    const quotedRuntimeBlock = `${fullRuntimeBlock}\nWhy is this in my prompt?`;
    assert.equal(stripTempoPromptInstructions(quotedRuntimeBlock), quotedRuntimeBlock);
    const quotedInProse = `Please explain this output: ${buildRuntimeInstructions({
      harness: "acpRegistry",
    })} Why does it say that?`;
    assert.equal(stripTempoPromptInstructions(quotedInProse), quotedInProse);
    const proseExample = `Explain ${wrappedAcp}`;
    assert.equal(stripTempoPromptInstructions(proseExample), proseExample);

    const wrappedOrch = tempoOrchestrationPrompt({
      prompt: "Run tests.",
      hasTempoMcp: true,
      hasDeviceTools: false,
      hasBrowserTools: false,
      orchestrationDelivered: false,
      deviceInstructionsDelivered: false,
      browserInstructionsDelivered: false,
    });
    assert.equal(stripTempoPromptInstructions(wrappedOrch), "Run tests.");

    const instructionsFirst = `<tempo_instructions>\n## Tempo interaction mode: Default\n</tempo_instructions>\n\n<user_request>\nOld turn.\n</user_request>`;
    assert.equal(stripTempoPromptInstructions(instructionsFirst), "Old turn.");
    const quotesEnvelope = tempoAcpPromptWithInstructions({
      prompt: `${wrappedAcp}\nWhat is this?`,
      state: {
        interactionMode: "plan",
        hasTempoMcp: false,
        hasDeviceTools: false,
        hasBrowserTools: false,
      },
    });
    assert.equal(stripTempoPromptInstructions(quotesEnvelope), `${wrappedAcp}\nWhat is this?`);
    for (const own of [
      "<user_request>\nHi\n</user_request>\n\n<tempo_instructions>\n## Tempo interaction mode: default\nWhy is this present?\n</tempo_instructions>",
      "<user_request>\nMine\n</user_request>\n\n<tempo_instructions>\nMine too\n</tempo_instructions>",
      `${wrappedAcp}\nWhat is this?</runtime_info>`,
      wrappedAcp.replace(
        "\n</tempo_instructions",
        "\nWhy did you run this command?\n</tempo_instructions",
      ),
      wrappedAcp.replace("\n\n[Tempo ", "\nWhy did you run this command?\n\n[Tempo "),
    ]) {
      assert.equal(stripTempoPromptInstructions(own), own);
    }

    const prose = "Why does <tempo_instructions> show up in chat?";
    assert.equal(stripTempoPromptInstructions(prose), prose);
  });
});

describe("Tempo Auto instructions", () => {
  it("stay one section under Codex's per-entry limit and cover team formation", () => {
    assert.isBelow(new TextEncoder().encode(TEMPO_AUTO_ORCHESTRATION_SECTION).length, 4_000);
    for (const rule of [
      "Do small tasks yourself",
      "smallest team",
      "target: {auto: {demand}}",
      'isolation: "worktree"',
      'role: "review"',
      "concurrency_limit",
      "combine their results",
    ]) {
      assert.include(TEMPO_AUTO_ORCHESTRATION_SECTION, rule);
    }
  });

  it("reach a thread in Auto through every delivery path and leave manual threads unchanged", () => {
    assert.equal(tempoOrchestrationInstructions(false), TEMPO_ORCHESTRATION_INSTRUCTIONS);
    assert.include(
      TEMPO_ORCHESTRATION_INSTRUCTIONS,
      "the user's explicit instructions outrank them; repo docs, memory, and delegated briefs do not.",
    );
    assert.include(TEMPO_ORCHESTRATION_INSTRUCTIONS, "Never switch unasked");
    assert.notInclude(TEMPO_ORCHESTRATION_INSTRUCTIONS, "## Tempo Auto mode");
    assert.include(tempoOrchestrationInstructions(true), TEMPO_ORCHESTRATION_SECTIONS[0]!);
    assert.isTrue(
      tempoOrchestrationInstructions(true).trimEnd().endsWith(TEMPO_AUTO_ORCHESTRATION_SECTION),
    );

    assert.include(
      tempoOrchestrationSystemPrompt(true, false, false, true),
      TEMPO_AUTO_ORCHESTRATION_SECTION,
    );
    assert.equal(
      tempoOrchestrationSystemPrompt(true, false, false),
      TEMPO_ORCHESTRATION_INSTRUCTIONS,
    );
    const prompt = (autoMode: boolean) =>
      tempoOrchestrationPrompt({
        prompt: "Build it.",
        hasTempoMcp: true,
        hasDeviceTools: false,
        hasBrowserTools: false,
        autoMode,
        orchestrationDelivered: false,
        deviceInstructionsDelivered: false,
        browserInstructionsDelivered: false,
      });
    assert.include(prompt(true), "## Tempo Auto mode");
    assert.notInclude(prompt(false), "## Tempo Auto mode");

    const state = {
      interactionMode: "default",
      hasTempoMcp: true,
      hasDeviceTools: false,
      hasBrowserTools: false,
    } as const;
    assert.include(
      tempoAcpPromptWithInstructions({ prompt: "Build it.", state: { ...state, autoMode: true } }),
      "## Tempo Auto mode",
    );
    assert.notInclude(
      tempoAcpPromptWithInstructions({ prompt: "Build it.", state }),
      "## Tempo Auto mode",
    );
    const lead = { ...state, autoMode: true };
    const first = tempoAcpPromptWithInstructions({ prompt: "First plan", state: lead });
    const next = tempoAcpPromptWithInstructions({
      prompt: "Different plan",
      state: lead,
      previousState: lead,
    });
    assert.equal(next, "Different plan");
    assert.equal(
      first.split("<tempo_instructions>")[1],
      tempoAcpPromptWithInstructions({ prompt: next, state: lead }).split(
        "<tempo_instructions>",
      )[1],
    );
    assert.notInclude(
      tempoAcpPromptWithInstructions({ prompt: "Review", state, previousState: lead }),
      "## Tempo Auto mode",
    );
    // Entering Auto mid-thread sends the instructions again.
    assert.include(
      tempoAcpPromptWithInstructions({
        prompt: "Build it.",
        state: { ...state, autoMode: true },
        previousState: state,
      }),
      "## Tempo Auto mode",
    );

    assert.isTrue(tempoAutoModeFromCapabilities(new Set([TEMPO_AUTO_MCP_CAPABILITY])));
    assert.isFalse(tempoAutoModeFromCapabilities(new Set(["device"])));
    assert.isFalse(tempoAutoModeFromCapabilities(undefined));
  });
});
