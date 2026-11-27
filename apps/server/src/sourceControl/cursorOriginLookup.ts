import { isExecutableOnPath } from "@drgloo/source-control-core/server/discovery";
import * as Effect from "effect/Effect";

const CURSOR_ORIGIN = "cursor-origin";
const ORIGIN_COMMAND = "origin";

/**
 * Background pull-request lookup must not run when Origin is the host and its CLI is absent.
 * Calling it fails every sync and would otherwise look like the branch has no pull request.
 */
export const cursorOriginLookupUnavailable = Effect.fnUntraced(function* (
  provider: string | undefined,
) {
  if (provider !== CURSOR_ORIGIN) return false;
  return !(yield* isExecutableOnPath(ORIGIN_COMMAND));
});
