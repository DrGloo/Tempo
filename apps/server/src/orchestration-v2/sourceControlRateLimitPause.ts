import { PullRequestProviderError } from "@drgloo/source-control-core/server/PullRequestProvider";
import { SourceControlRateLimitPausedError } from "@drgloo/source-control-core/server/SourceControlRateLimit";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const isPullRequestProviderError = Schema.is(PullRequestProviderError);
const isRateLimitPausedError = Schema.is(SourceControlRateLimitPausedError);

/** When a failure is a host rate limit, the epoch ms it lifts (if known); undefined otherwise. */
export function rateLimitRetryAt(cause: Cause.Cause<unknown>): number | undefined {
  let error: unknown = Cause.squash(cause);
  while (error instanceof Error) {
    if (isRateLimitPausedError(error)) return error.retryAt;
    if (isPullRequestProviderError(error) && error.reason === "rate-limited") return error.retryAt;
    error = error.cause;
  }
  return undefined;
}

/**
 * Logs a sweep failure. A rate limit is expected and refused before any request, so it logs
 * one quiet line with its reset instead of a warning stack on every sweep until then.
 */
export const logSweepFailure = (
  message: string,
  annotations: Readonly<Record<string, unknown>>,
  cause: Cause.Cause<unknown>,
) => {
  const retryAt = rateLimitRetryAt(cause);
  if (retryAt === undefined) {
    return Effect.logWarning(message, { ...annotations, cause: Cause.pretty(cause) });
  }
  return Effect.logDebug(`${message}: source control rate limit`, {
    ...annotations,
    retryAt: Number.isFinite(retryAt) ? DateTime.formatIso(DateTime.makeUnsafe(retryAt)) : null,
  });
};
