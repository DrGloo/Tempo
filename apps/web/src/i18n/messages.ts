import {
  decodeOptions,
  getReactI18nCache,
  gtFallback,
  useMessages as useGtMessages,
} from "gt-react";

import { DEFAULT_LOCALE } from "./locales";

export type MessageResolver = ReturnType<typeof useGtMessages>;

/** gt-i18n@2 Msg values from shared/client-runtime; gt-react cannot decode them. */
function resolveMessage(message: unknown, values?: unknown): string {
  if (typeof message === "string") return message;
  if (message == null) return "";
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
        const value = (merged as Record<string, unknown>)[part[0]!];
        return value == null ? "" : String(value);
      }
      return "";
    })
    .join("");
}

let activeLocale = DEFAULT_LOCALE;

/** The runtime calls this once the locale's catalog is in GT's cache. */
export function setActiveLocale(locale: string): void {
  activeLocale = locale;
}

/** The UI language for Intl formatting outside React; components use GT's `useLocale()`. */
export function getActiveLocale(): string {
  return activeLocale;
}

function resolve(message: string, variables: Parameters<MessageResolver>[1] = {}): string {
  const decoded = decodeOptions(message);
  const options = typeof decoded?.$_source === "string" ? decoded : variables;
  const source = typeof decoded?.$_source === "string" ? decoded.$_source : message;
  // English never touches GT, so this also runs in unit tests where GT was never initialized.
  const target =
    activeLocale === DEFAULT_LOCALE
      ? undefined
      : getReactI18nCache().lookupTranslation(activeLocale, source, { ...options, $format: "ICU" });
  // Untranslated text is English, so it takes English plural rules.
  return typeof target === "string"
    ? gtFallback(target, { ...options, $locale: activeLocale, $_fallback: source })
    : gtFallback(source, { ...options, $locale: DEFAULT_LOCALE });
}

/**
 * Resolves UI copy in the active language. Accepts gt-react `msg()` strings and
 * client-runtime/shared gt-i18n@2 Msg objects (gt-react cannot decode the latter).
 */
function bridgeMessageResolver(resolve: MessageResolver): MessageResolver {
  return ((message, variables) => {
    if (typeof message === "string") return resolve(message, variables);
    return resolveMessage(message, variables);
  }) as MessageResolver;
}

/**
 * Resolves a `msg()` string in the current UI language, at call time. For code outside React
 * (toasts, stores, announcements). Components use `useMessages()` so they re-render on a switch.
 */
export const m = ((message, variables) =>
  typeof message === "string"
    ? resolve(message, variables)
    : resolveMessage(message, variables)) as MessageResolver;

/** Like gt-react's `useMessages`, but safe for gt-i18n@2 Msg values from client-runtime/shared. */
export function useMessages(): MessageResolver {
  return bridgeMessageResolver(useGtMessages());
}
