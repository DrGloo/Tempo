import { initializeI18nConfig } from "gt-i18n/internal";

/**
 * gt-react initializes gt-i18n@1. client-runtime imports gt-i18n@2, whose
 * `mFallback` reads a separate config singleton. Without this, Vite can leave
 * that singleton marked initialized without `formatMessageTree`, and every
 * `mFallback` call throws.
 */
export function initializeClientRuntimeI18n(defaultLocale: string): void {
  initializeI18nConfig({ defaultLocale });
}
