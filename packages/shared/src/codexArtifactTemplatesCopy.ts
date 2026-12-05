import { msg } from "gt-i18n";
import type { MessageResolver } from "./messageResolver.ts";
import { bridgeResolver } from "./resolveMarked.ts";

import type { CodexArtifactTemplateKind } from "./codexArtifactTemplates.ts";

const PRESENTATION_LABEL_BY_KIND = {
  document: msg("Document template"),
  presentation: msg("Presentation template"),
  spreadsheet: msg("Spreadsheet template"),
  site: msg("Site template"),
  "google-docs": msg("Google Doc template"),
  "google-slides": msg("Google Slides template"),
  "google-sheets": msg("Google Sheet template"),
  image: msg("Image template"),
  email: msg("Email template"),
  slack: msg("Slack template"),
} satisfies Record<CodexArtifactTemplateKind, string>;

/** @public */
export function codexArtifactTemplatePresentationLabel(
  kind: CodexArtifactTemplateKind,
  resolve: MessageResolver = bridgeResolver(),
): string {
  resolve = bridgeResolver(resolve);
  return resolve(PRESENTATION_LABEL_BY_KIND[kind]);
}
