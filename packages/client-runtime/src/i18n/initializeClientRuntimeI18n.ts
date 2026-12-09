import { initializeI18nConfig } from "gt-i18n/internal";

/**
 * client-runtime is pinned to gt-i18n@1.0.40, the same major gt-react initializes.
 * shared stays on gt-i18n@2. This sets the @1 config's default locale before `mFallback`.
 */
export function initializeClientRuntimeI18n(defaultLocale: string): void {
  initializeI18nConfig({ defaultLocale });
}
