import { resolveLocaleSelection } from "@drgloo/client-runtime/locales";

import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "./locales";
import { readSystemLocales } from "./systemLocales";

/** The catalog and number format for the saved `language`; unset means English. */
export const savedLanguageLocales = (language: string | undefined) =>
  resolveLocaleSelection(
    language ?? DEFAULT_LOCALE,
    // The device languages, not GT's getLocale(): that answers with the language on screen.
    readSystemLocales(),
    SUPPORTED_LOCALES,
    DEFAULT_LOCALE,
  );
