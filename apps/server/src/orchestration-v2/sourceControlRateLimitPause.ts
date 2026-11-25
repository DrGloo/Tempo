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

function pausedRetryAt(error: unknown): number | undefined {
  while (error instanceof Error) {
    if (isRateLimitPausedError(error)) return error.retryAt;
    error = error.cause;
  }
  return undefined;
}

/**
 * The reset of a known rate-limit pause, when every failure in the cause is one; undefined when
 * anything else failed. A pause is refused before any request is sent.
 */
function knownPauseRetryAt(cause: Cause.Cause<unknown>): number | undefined {
  let latest: number | undefined;
  for (const reason of cause.reasons) {
    if (!Cause.isFailReason(reason)) return undefined;
    const retryAt = pausedRetryAt(reason.error);
    if (retryAt === undefined) return undefined;
    latest = latest === undefined ? retryAt : Math.max(latest, retryAt);
  }
  return latest;
}

/**
 * Logs a sweep failure. A known pause repeats on every sweep until its reset, so it logs one
 * quiet line with the reset instead of a warning stack. A host's own rate-limit response still
 * warns: it means a request went out.
 */
export const logSweepFailure = (
  message: string,
  annotations: Readonly<Record<string, unknown>>,
  cause: Cause.Cause<unknown>,
) => {
  const retryAt = knownPauseRetryAt(cause);
  if (retryAt === undefined) {
    return Effect.logWarning(message, { ...annotations, cause: Cause.pretty(cause) });
  }
  return Effect.logDebug(`${message}: source control rate limit`, {
    ...annotations,
    retryAt: Number.isFinite(retryAt) ? DateTime.formatIso(DateTime.makeUnsafe(retryAt)) : null,
  });
};
