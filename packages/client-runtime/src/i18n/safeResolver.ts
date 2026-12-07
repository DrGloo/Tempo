import type { MessageResolver } from "../errors/translatable.ts";
import { resolveMessage } from "./resolveMessage.ts";

export function safeResolver(
  resolve: MessageResolver = resolveMessage as MessageResolver,
): MessageResolver {
  return ((message: unknown, _values?: unknown) => {
    if (typeof message === "string") {
      try {
        const out = resolve(message as never);
        if (typeof out === "string") return out;
      } catch {
        // fall through
      }
    }
    return (resolveMessage as (m: unknown) => string)(message);
  }) as MessageResolver;
}
