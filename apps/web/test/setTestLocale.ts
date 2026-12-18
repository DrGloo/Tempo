import { getTranslationsSnapshot } from "gt-react";
import { setActiveLocale } from "../src/i18n/messages";

export async function setTestLocale(locale: string) {
  await getTranslationsSnapshot(locale);
  setActiveLocale(locale);
}
