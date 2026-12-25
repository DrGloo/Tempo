import { OrchestratorMcpFailure } from "@drgloo/contracts/orchestratorMcp";
import { PlaygroundCommand, PlaygroundResult } from "@drgloo/contracts/playground";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";
import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import { PlaygroundService } from "../../../playground/PlaygroundService.ts";
import { McpInvocationContext } from "../../McpInvocationContext.ts";

export const PlaygroundToolkit = Toolkit.make(
  Tool.make("tempo_playground", {
    description:
      "Manage Agents Playground rooms on this server. Only create when explicitly asked for a Playground. Participants share a project's checkout and public replies, taking turns up to turnLimit including a final summary. Use distinct names. Reuse requestId on retry. Get the latest room version before changing it. Stop preserves files.",
    parameters: Schema.Struct({ command: PlaygroundCommand }),
    success: PlaygroundResult,
    failure: OrchestratorMcpFailure,
    failureMode: "return" as const,
    dependencies: [McpInvocationContext, ThreadManagementService, PlaygroundService],
  })
    .annotate(Tool.Title, "Agents Playground")
    .annotate(Tool.Destructive, true),
);
