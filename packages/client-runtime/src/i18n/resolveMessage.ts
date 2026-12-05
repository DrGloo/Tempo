import { isMsg, mFallback, type Msg } from "gt-i18n";

/**
 * gt-react (gt-i18n@1 / react-core) and client-runtime (gt-i18n@2) share
 * `globalThis.__generaltranslation.i18n.i18nConfig`. After SPA init that
 * config lacks `formatMessageTree`, so @2's `mFallback` throws. Prefer the
 * real resolver, then fall back to source text from the Msg tree.
 */
export function resolveMessage(message: unknown, values?: unknown): string {
  try {
    return mFallback(message as never, values as never);
  } catch {
    return englishFromMessage(message, values);
  }
}

function englishFromMessage(message: unknown, values?: unknown): string {
  if (message == null) return message as never;
  if (typeof message === "string") return message;
  if (!isMsg(message)) return String(message);
  return renderMsgTree(message, values);
}

function renderMsgTree(message: Msg, values?: unknown): string {
  const tree = (message as { tree?: unknown }).tree;
  if (!Array.isArray(tree)) return String(message);
  const merged =
    values && typeof values === "object"
      ? { ...(message as { values?: Record<string, unknown> }).values, ...(values as object) }
      : ((message as { values?: Record<string, unknown> }).values ?? {});
  return tree
    .map((part) => {
      if (typeof part === "string") return part;
      if (Array.isArray(part) && typeof part[0] === "string") {
        const value = (merged as Record<string, unknown>)[part[0]];
        return value == null ? "" : String(value);
      }
      return "";
    })
    .join("");
}
