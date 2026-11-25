import { assert, describe, it } from "@effect/vitest";

import {
  TEMPO_DEVICE_TOOL_INSTRUCTIONS,
  TEMPO_DEVICE_TOOL_INSTRUCTIONS_WITH_TOOL_SEARCH,
  TEMPO_ORCHESTRATION_INSTRUCTIONS,
  tempoAcpPromptWithInstructions,
  tempoOrchestrationPrompt,
  tempoOrchestrationSystemPrompt,
} from "./orchestrationInstructions.ts";

describe("Tempo device instructions", () => {
  it("route device work through device_open and give Claude the line that loads the tools", () => {
    for (const intent of ["`device_list`", "`device_open`", "`agent-device`", "ssh", "`hostId`"]) {
      assert.include(TEMPO_DEVICE_TOOL_INSTRUCTIONS, intent);
    }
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
      "follow its advice once, but never reuse or close another session; if it still fails,",
    );
  });

  it("reach OpenCode and Cursor only when the session holds device access", () => {
    assert.include(tempoOrchestrationSystemPrompt(true, true), TEMPO_DEVICE_TOOL_INSTRUCTIONS);
    assert.notInclude(tempoOrchestrationSystemPrompt(true, false), "## Tempo devices");
    assert.isUndefined(tempoOrchestrationSystemPrompt(false, true));

    const firstRun = (hasDeviceTools: boolean) =>
      tempoOrchestrationPrompt({
        prompt: "Check the login screen.",
        hasTempoMcp: true,
        hasDeviceTools,
        orchestrationDelivered: false,
        deviceInstructionsDelivered: false,
      });
    assert.include(firstRun(true), TEMPO_DEVICE_TOOL_INSTRUCTIONS);
    assert.notInclude(firstRun(false), "## Tempo devices");

    const laterRun = (deviceInstructionsDelivered: boolean) =>
      tempoOrchestrationPrompt({
        prompt: "Check the login screen.",
        hasTempoMcp: true,
        hasDeviceTools: true,
        orchestrationDelivered: true,
        deviceInstructionsDelivered,
      });
    assert.include(laterRun(false), TEMPO_DEVICE_TOOL_INSTRUCTIONS);
    assert.notInclude(laterRun(false), TEMPO_ORCHESTRATION_INSTRUCTIONS.trim());
    assert.equal(laterRun(true), "Check the login screen.");

    // A provider's own guidance reaches a conversation that already had the rest.
    const providerRun = (providerInstructionsDelivered: boolean) =>
      tempoOrchestrationPrompt({
        prompt: "Check the login screen.",
        hasTempoMcp: true,
        hasDeviceTools: false,
        orchestrationDelivered: true,
        deviceInstructionsDelivered: false,
        providerInstructions: "Mark awaited shells.",
        providerInstructionsDelivered,
      });
    assert.include(providerRun(false), "Mark awaited shells.");
    assert.notInclude(providerRun(false), TEMPO_ORCHESTRATION_INSTRUCTIONS.trim());
    assert.equal(providerRun(true), "Check the login screen.");
  });

  it("reach ACP agents again when device access changes mid-thread", () => {
    const state = { interactionMode: "default", hasTempoMcp: true, hasDeviceTools: false } as const;
    const withDevices = tempoAcpPromptWithInstructions({
      prompt: "Check the login screen.",
      state: { ...state, hasDeviceTools: true },
      previousState: state,
    });
    assert.include(withDevices, TEMPO_DEVICE_TOOL_INSTRUCTIONS);
    assert.equal(
      tempoAcpPromptWithInstructions({ prompt: "Again.", state, previousState: state }),
      "Again.",
    );
    assert.notInclude(tempoAcpPromptWithInstructions({ prompt: "Hi.", state }), "## Tempo devices");
  });
});
