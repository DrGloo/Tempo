import { OrchestratorMcpFailure } from "@drgloo/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";
import { PlaygroundService } from "../../../playground/PlaygroundService.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { PlaygroundToolkit } from "./tools.ts";

export const layer = McpToolAccess.toLayer(PlaygroundToolkit, {
  tempo_playground: McpToolAccess.writesOwnerWork("manage Agents Playground rooms", ({ command }) =>
    Effect.gen(function* () {
      const service = yield* PlaygroundService;
      return yield* service
        .execute(command)
        .pipe(
          Effect.mapError(
            ({ message }) => new OrchestratorMcpFailure({ code: "invalid_request", message }),
          ),
        );
    }),
  ),
});
