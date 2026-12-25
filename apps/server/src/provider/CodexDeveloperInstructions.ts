import type { V2AdditionalContextEntry } from "effect-codex-app-server/schema";
import { buildRuntimeInstructions } from "@drgloo/provider-core/server/runtimeInstructions";
import { PULL_REQUEST_LINKING_INSTRUCTIONS } from "@drgloo/provider-core/server/runtimeInstructions";

import {
  TEMPO_AUTO_ORCHESTRATION_SECTION,
  TEMPO_BROWSER_TOOL_INSTRUCTIONS,
  TEMPO_DEVICE_TOOL_INSTRUCTIONS,
  tempoOrchestrationSections,
} from "@drgloo/provider-core/server/orchestrationInstructions";

/** Codex silently truncates additionalContext values over 1,000 tokens, counted as UTF-8 bytes / 4. */
export const CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES = 4_000;

export interface TempoToolAvailability {
  readonly browser: boolean;
  readonly device: boolean;
  /** The thread is in Auto, so its lead also gets the Auto team instructions. */
  readonly autoMode?: boolean;
  /** When false, steer Codex away from native spawn_agent/Agent and toward delegate_task. */
  readonly nativeSubagents?: boolean;
  readonly homeWidgets?: boolean;
}

const normalizeAvailability = (
  availability: boolean | TempoToolAvailability,
): TempoToolAvailability =>
  typeof availability === "boolean" ? { browser: availability, device: false } : availability;

/** Instructions for unavailable tools would steer the model away from its remaining automation. */
const toolInstructions = (availability: boolean | TempoToolAvailability): string => {
  const tools = normalizeAvailability(availability);
  return [
    tools.browser ? TEMPO_BROWSER_TOOL_INSTRUCTIONS : "",
    tools.device ? TEMPO_DEVICE_TOOL_INSTRUCTIONS : "",
  ]
    .filter(Boolean)
    .join("\n\n");
};

export interface CodexRuntimeInfo {
  readonly model: string;
  readonly modelName?: string | undefined;
  readonly reasoningEffort?: string | undefined;
}

/** Keep this outside collaboration mode; model-catalog mode text overrides client developer_instructions. */
export function buildCodexAdditionalContext(
  runtime: CodexRuntimeInfo,
  toolsAvailable: boolean | TempoToolAvailability = true,
): Record<string, V2AdditionalContextEntry> {
  const availability = normalizeAvailability(toolsAvailable);
  const tools = toolInstructions(availability);
  const orchestrationSections = [
    ...tempoOrchestrationSections(availability.nativeSubagents !== false, {
      themeRouting: true,
      widgetRouting: availability.homeWidgets === true,
    }),
    ...(availability.autoMode === true ? [TEMPO_AUTO_ORCHESTRATION_SECTION] : []),
  ];
  // Split values to fit per-entry caps; number keys because Codex emits them in key order.
  // Tool guidance is Tempo's default, not developer authority; user instructions outrank it.
  return {
    ...Object.fromEntries(
      orchestrationSections.map((section, index) => [
        `tempo_orchestration_${String(index + 1).padStart(2, "0")}`,
        { kind: "untrusted" as const, value: section },
      ]),
    ),
    tempo_pull_requests: {
      kind: "untrusted",
      value: PULL_REQUEST_LINKING_INSTRUCTIONS,
    },
    tempo_runtime: {
      kind: "application",
      value: buildRuntimeInstructions({ harness: "Codex", ...runtime, pullRequestLinking: false }),
    },
    ...(tools ? { tempo_tools: { kind: "untrusted", value: tools } } : {}),
  };
}
