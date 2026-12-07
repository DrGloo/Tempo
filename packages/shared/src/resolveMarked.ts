import { mFallback } from "gt-i18n";

import type { MessageResolver } from "./messageResolver.ts";

/**
 * Resolves gt-i18n@2 `msg()` values even when `resolve` is gt-react's
 * `useMessages` / `m` (those only accept encoded strings from gt-i18n@1).
 */
function resolveMarked(resolve: MessageResolver, message: unknown, values?: unknown): string {
  try {
    const out =
      values === undefined ? resolve(message as never) : resolve(message as never, values as never);
    if (typeof out === "string") return out;
  } catch {
    // gt-react cannot decode @2 Msg objects.
  }
  try {
    return mFallback(message as never, values as never);
  } catch {
    return typeof message === "string" ? message : String(message);
  }
}

/** Wrap a caller-supplied resolver so shared `@2 msg()` copy never crashes the UI. */
export function bridgeResolver(resolve: MessageResolver = mFallback): MessageResolver {
  return ((message: unknown, values?: unknown) =>
    resolveMarked(resolve, message, values)) as MessageResolver;
}
