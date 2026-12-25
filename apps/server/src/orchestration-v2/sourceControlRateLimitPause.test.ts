import { SourceControlProviderKind } from "@drgloo/contracts/sourceControl";
import { PullRequestProviderError } from "@drgloo/source-control-core/server/PullRequestProvider";
import { SourceControlRateLimitPausedError } from "@drgloo/source-control-core/server/SourceControlRateLimit";
import { assert, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import * as References from "effect/References";

import { logSweepFailure } from "./sourceControlRateLimitPause.ts";

const retryAt = Date.parse("2026-11-25T12:00:00.000Z");
const paused = new SourceControlRateLimitPausedError({
  provider: SourceControlProviderKind.make("github"),
  host: "github.com",
  retryAt,
});

const capture = (cause: Cause.Cause<unknown>) =>
  Effect.gen(function* () {
    const logs: Array<{ readonly level: string; readonly text: string }> = [];
    const logger = Logger.make(({ logLevel, message }) => {
      logs.push({ level: logLevel, text: JSON.stringify(message) });
    });
    yield* logSweepFailure("automatic thread settlement skipped", { threadId: "t1" }, cause).pipe(
      Effect.provide(Logger.layer([logger], { mergeWithExisting: false })),
      Effect.provideService(References.MinimumLogLevel, "All"),
    );
    return logs;
  });

it.effect("logs a known rate-limit pause quietly with its reset, not a warning stack", () =>
  Effect.gen(function* () {
    // Branch lookups surface the pause wrapped in their own error.
    const wrapped = new Error("branch pull request lookup failed", { cause: paused });
    for (const cause of [Cause.fail(paused), Cause.fail(wrapped)]) {
      const logs = yield* capture(cause);
      assert.lengthOf(logs, 1);
      assert.equal(logs[0]!.level, "Debug");
      assert.include(logs[0]!.text, "2026-11-25T12:00:00.000Z");
      assert.notInclude(logs[0]!.text, "SourceControlRateLimitPausedError");
    }
  }),
);

it.effect("keeps the warning stack for other failures", () =>
  Effect.gen(function* () {
    const logs = yield* capture(Cause.fail(new Error("gh exited with code 1")));
    assert.lengthOf(logs, 1);
    assert.equal(logs[0]!.level, "Warn");
    assert.include(logs[0]!.text, "gh exited with code 1");
  }),
);

it.effect("warns for a host's own rate-limit response and for a pause mixed with a defect", () =>
  Effect.gen(function* () {
    const limited = new PullRequestProviderError({
      provider: SourceControlProviderKind.make("github"),
      operation: "summary",
      reason: "rate-limited",
      detail: "API rate limit exceeded (HTTP 403).",
      retryAt,
    });
    const mixed = Cause.combine(Cause.fail(paused), Cause.die(new Error("decoder crashed")));
    for (const cause of [Cause.fail(limited), mixed]) {
      const logs = yield* capture(cause);
      assert.lengthOf(logs, 1);
      assert.equal(logs[0]!.level, "Warn");
    }
  }),
);
