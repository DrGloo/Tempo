import * as Cause from "effect/Cause";

// The feed is often absent (private repo, no releases, offline), so these failures stay quiet.
const FEED_UNAVAILABLE_CODES = new Set([
  "ERR_UPDATER_LATEST_VERSION_NOT_FOUND",
  "ERR_UPDATER_NO_PUBLISHED_VERSIONS",
  "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND",
  "ERR_UPDATER_RELEASE_NOT_FOUND",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "ENETDOWN",
]);
const UNAVAILABLE_HTTP_STATUSES = new Set([401, 403, 404, 410, 429]);
const MAX_CAUSE_DEPTH = 4;

function isUnavailableHttpStatus(status: unknown): boolean {
  return (
    typeof status === "number" &&
    (UNAVAILABLE_HTTP_STATUSES.has(status) || (status >= 500 && status <= 599))
  );
}

function messageSaysUnavailable(message: string): boolean {
  if (/\bnet::ERR_[A-Z_]+/.test(message)) return true;
  const status = /\bHttpError:\s*(\d{3})\b/.exec(message)?.[1];
  return status !== undefined && isUnavailableHttpStatus(Number(status));
}

/**
 * True when an update check failed only because the feed could not be reached or does not exist
 * (401/403/404, rate limits, server errors, DNS or connection failures), not because the
 * update itself is bad.
 */
export function isUpdateFeedUnavailable(cause: unknown, depth = 0): boolean {
  if (depth > MAX_CAUSE_DEPTH || cause === null || cause === undefined) return false;
  if (Cause.isCause(cause)) {
    return cause.reasons.some((reason) =>
      reason._tag === "Fail"
        ? isUpdateFeedUnavailable(reason.error, depth + 1)
        : reason._tag === "Die" && isUpdateFeedUnavailable(reason.defect, depth + 1),
    );
  }
  if (typeof cause === "string") return messageSaysUnavailable(cause);
  if (typeof cause !== "object") return false;

  const error = cause as {
    readonly code?: unknown;
    readonly statusCode?: unknown;
    readonly message?: unknown;
    readonly cause?: unknown;
  };
  if (typeof error.code === "string" && FEED_UNAVAILABLE_CODES.has(error.code)) return true;
  if (isUnavailableHttpStatus(error.statusCode)) return true;
  if (typeof error.message === "string" && messageSaysUnavailable(error.message)) return true;
  return isUpdateFeedUnavailable(error.cause, depth + 1);
}
