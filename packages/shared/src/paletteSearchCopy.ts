import { msg, type Msg } from "gt-i18n";
import type { MessageResolver } from "./messageResolver.ts";
import { bridgeResolver } from "./resolveMarked.ts";

import type { SearchMatchHintField } from "./paletteSearch.ts";

const MATCH_HINT_LABELS: Readonly<Record<SearchMatchHintField, string | Msg>> = {
  "pull-request": msg({ context: "abbreviation of pull request" })`PR`,
  issue: msg("Issue"),
  branch: msg("Branch"),
  project: msg("Project"),
  environment: msg("Environment"),
  reference: msg("ID or link"),
};

/** @public */
export function searchMatchHintLabel(
  field: SearchMatchHintField,
  resolve: MessageResolver = bridgeResolver(),
): string {
  resolve = bridgeResolver(resolve);
  return resolve(MATCH_HINT_LABELS[field]);
}
