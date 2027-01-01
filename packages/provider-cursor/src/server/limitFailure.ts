import { makeProviderFailure } from "@drgloo/provider-core/server/failure";

import { isCursorAgentSdkRunnerError } from "./CursorAgentSdk.ts";

// The SDK maps backend details to codes like PRO_USER_USAGE_LIMIT or RATE_LIMITED, without a status.
const USAGE_LIMIT_CODE = /^\w*_usage_limit(?:_exceeded)?$/i;
// Short rate limits and capacity shortages. Cursor also sends spent allowances as RATE_LIMITED*.
const RATE_LIMIT_CODE =
  /^(?:resource_exhausted|rate_limited(?:_changeable)?|\w*_rate_limit(?:_exceeded)?)$/i;
// Cursor sends these for a spent weekly allowance and for a model the plan leaves out.
const PRICING_CODE = /^usage_pricing_required(?:_changeable)?$/i;
// Only the wording tells a spent allowance from the other refusals that share its code.
const USAGE_LIMIT_MESSAGE =
  /\b(?:usage limits?|out of usage|increase limits for faster responses|usage-based pricing)\b/i;
// Local SDK runs wrap ConnectError in an internal error whose code toRunError drops.
const CODELESS_USAGE_LIMIT_MESSAGE =
  /^\s*(?:(?:your\s+)?(?:(?:daily|weekly|monthly|free|pro|plan|team|account|api|cursor|included|on-demand)\s+){0,2}(?:usage|spend(?:ing)?)\s+limits?\s+(?:(?:has|have)\s+been\s+|was\s+|is\s+)?(?:reached|exceeded)|(?:you(?:'ve|\s+have)?\s+)?(?:hit|reached|exceeded)\s+(?:your|the)\s+(?:[\w-]+\s+){0,3}(?:usage|spend(?:ing)?)\s+limits?)\b/i;
const CODELESS_RATE_LIMIT_MESSAGE =
  /^\s*(?:(?:your\s+)?(?:(?:daily|weekly|monthly|free|pro|plan|team|account|api|cursor|included|on-demand)\s+){0,2}(?:rate|requests?)\s+limits?\s+(?:(?:has|have)\s+been\s+|was\s+|is\s+)?(?:reached|exceeded)|(?:you(?:'ve|\s+have)?\s+)?(?:hit|reached|exceeded)\s+(?:your|the)\s+(?:[\w-]+\s+){0,3}(?:rate|requests?)\s+limits?|rate[\s-]limited|too many requests)\b/i;
const GENERIC_CURSOR_ERROR_CODES = new Set([
  "",
  "error",
  "unknown",
  "unspecified",
  "custom",
  "custom_message",
  "provider_error",
]);

function hasGenericOrNoErrorCode(code: unknown): boolean {
  return (
    code == null || (typeof code === "string" && GENERIC_CURSOR_ERROR_CODES.has(code.toLowerCase()))
  );
}

/** Whether a Cursor run error or thrown SDK error is spent quota or a passing rate limit. */
export function cursorLimitKind(cause: unknown): "usage" | "rate" | undefined {
  const seen = new Set<unknown>();
  let current = isCursorAgentSdkRunnerError(cause) ? cause.cause : cause;
  while (typeof current === "object" && current !== null && !seen.has(current)) {
    seen.add(current);
    const rawCode = Reflect.get(current, "code");
    const code = typeof rawCode === "string" ? rawCode : "";
    const message = Reflect.get(current, "message");
    if (USAGE_LIMIT_CODE.test(code)) return "usage";
    const rateLimited =
      Reflect.get(current, "name") === "RateLimitError" ||
      Reflect.get(current, "status") === 429 ||
      RATE_LIMIT_CODE.test(code);
    if (
      (rateLimited || PRICING_CODE.test(code)) &&
      typeof message === "string" &&
      USAGE_LIMIT_MESSAGE.test(message)
    ) {
      return "usage";
    }
    if (rateLimited) return "rate";
    if (hasGenericOrNoErrorCode(rawCode) && typeof message === "string") {
      if (CODELESS_USAGE_LIMIT_MESSAGE.test(message)) return "usage";
      if (CODELESS_RATE_LIMIT_MESSAGE.test(message)) return "rate";
    }
    current = Reflect.get(current, "cause");
  }
  return undefined;
}

/** The failed turn's terminal fields. A passing rate limit keeps its class and backs off delegates. */
export function cursorTurnFailure(input: {
  readonly cause: unknown;
  readonly message: string | undefined;
  readonly class: "provider_error" | "transport_error";
}) {
  const kind = cursorLimitKind(input.cause);
  return {
    failure: makeProviderFailure(kind === "usage" ? { ...input, class: "usage_limit" } : input),
    ...(kind === "rate" ? { rateLimited: true } : {}),
  };
}
