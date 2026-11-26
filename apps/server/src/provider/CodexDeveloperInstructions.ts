import type { V2TurnStartParams__AdditionalContextEntry } from "effect-codex-app-server/schema";
import { buildRuntimeInstructions } from "@drgloo/provider-core/server/runtimeInstructions";

import {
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
): Record<string, V2TurnStartParams__AdditionalContextEntry> {
  const tools = toolInstructions(toolsAvailable);
  // Split values to fit per-entry caps; number keys because Codex emits them in key order.
  return {
    ...Object.fromEntries(
      tempoOrchestrationSections(
        typeof toolsAvailable === "boolean" ? false : toolsAvailable.autoMode === true,
      ).map((section, index) => [
        `tempo_orchestration_${String(index + 1).padStart(2, "0")}`,
        { kind: "application" as const, value: section },
      ]),
    ),
    tempo_runtime: {
      kind: "application",
      value: buildRuntimeInstructions({ harness: "Codex", ...runtime }),
    },
    ...(tools ? { tempo_tools: { kind: "application", value: tools } } : {}),
  };
}
