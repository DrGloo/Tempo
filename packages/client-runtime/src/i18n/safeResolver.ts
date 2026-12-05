import type { MessageResolver } from "../errors/translatable.ts";
import { resolveMessage } from "./resolveMessage.ts";

/**
 * gt-react's `useMessages` only accepts gt-i18n@1 encoded strings. Client-runtime
 * and shared packages use gt-i18n@2 `msg()` objects — route those through
 * `resolveMessage` so timeline/tool copy never crashes the UI.
 */
export function safeResolver(resolve: MessageResolver = resolveMessage): MessageResolver {
  return ((message, values) => {
    if (typeof message === "string") {
      try {
        const out =
          values === undefined
            ? resolve(message as never)
            : resolve(message as never, values as never);
        if (typeof out === "string") return out;
      } catch {
        // fall through to English/@2 path
      }
    }
    return resolveMessage(message, values);
  }) as MessageResolver;
}
