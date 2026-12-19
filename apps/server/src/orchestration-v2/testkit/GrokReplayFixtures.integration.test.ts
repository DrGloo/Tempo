import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Effect from "effect/Effect";
import { describe } from "@effect/vitest";

import { GrokOrchestratorReplayHarness } from "../Adapters/GrokAdapterV2.testkit.ts";
import { itRunsReplayFixtures, runReplayFixture } from "../../../testkit/ProviderReplayFixtures.ts";

// Server settings always resolve a Grok instance as disabled, so the orchestrator refuses the
// follow-up runs these fixtures replay: background wakes and a queued turn's start.
const NEEDS_ENABLED_INSTANCE = new Set([
  "grok_background_bash",
  "grok_background_bash_fast_wake",
  "grok_background_subagent",
  "grok_monitor",
  "queued_turn",
]);

describe("Grok replay fixtures", () => {
  itRunsReplayFixtures(
    "grok",
    (input) =>
      runReplayFixture({ ...input, harness: GrokOrchestratorReplayHarness }).pipe(
        Effect.provide(NodeCrypto.layer),
      ),
    NEEDS_ENABLED_INSTANCE,
  );
});
