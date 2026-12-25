import { assert } from "@effect/vitest";
import type { ProviderReplayTranscript } from "@drgloo/contracts/orchestrationV2";

import type { OrchestratorV2ScenarioResult } from "../../OrchestratorScenario.ts";
import { assertBaseProjection, projectionFor } from "../shared.ts";

/** The usage-limit failure Claude reports through a CLIProxyAPI hub with every account spent. */
function claudeUsageLimitFailure(
  result: OrchestratorV2ScenarioResult,
  transcript: ProviderReplayTranscript,
) {
  assertBaseProjection({ result, transcript, runCount: 1, runStatuses: ["failed"] });
  const error = projectionFor(result, transcript.scenario).turnItems.find(
    (item) => item.type === "error",
  );
  if (error?.type !== "error") throw new Error("expected an error turn item");
  assert.equal(error.failure.class, "usage_limit");
  assert.equal(error.failure.code, "api_error_429");
  return error.failure;
}

/**
 * Auto lead recovery reads this as a refusal before work: the adapter attests it, the turn spent no
 * output tokens, and the only reply is the CLI's own notice in that turn (LeadRecovery.test.ts).
 */
function assertClaudeRefusalEvidence(
  result: OrchestratorV2ScenarioResult,
  transcript: ProviderReplayTranscript,
) {
  const projection = projectionFor(result, transcript.scenario);
  const error = projection.turnItems.find((item) => item.type === "error");
  if (error?.type !== "error") throw new Error("expected an error turn item");
  assert.equal(error.failure.rejection, "quota");
  const refused = projection.providerTurns.find((turn) => turn.id === error.providerTurnId);
  assert.equal(refused?.turnTokenUsage?.outputTokens, 0);
  assert.deepEqual(
    projection.turnItems
      .filter((item) => item.type !== "user_message" && item.id !== error.id)
      .map((item) => [item.type, item.providerTurnId]),
    [["assistant_message", error.providerTurnId]],
  );
}

export function assertClaudeUsageLimitOutput(
  result: OrchestratorV2ScenarioResult,
  transcript: ProviderReplayTranscript,
) {
  // The hub drops the upstream rate-limit headers, so the CLI reports no reset time.
  assert.isNull(claudeUsageLimitFailure(result, transcript).resetAt);
  assertClaudeRefusalEvidence(result, transcript);
}
