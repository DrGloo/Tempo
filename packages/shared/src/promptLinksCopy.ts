import { msg } from "gt-i18n";
import type { MessageResolver } from "./messageResolver.ts";
import { bridgeResolver } from "./resolveMarked.ts";

import {
  type LinkedPrompt,
  type NewThreadLink,
  parseNewThreadLink as parseNewThreadLinkWith,
  parseThreadLinkPrompt as parseThreadLinkPromptWith,
  PROMPT_LINK_MAX_PROMPT_LENGTH,
  type PromptLinkError,
  type PromptLinkResult,
} from "./promptLinks.ts";

function promptLinkErrorMessage(error: PromptLinkError, resolve: MessageResolver): string {
  switch (error) {
    case "prompt-too-long":
      return resolve(
        msg`This prompt is longer than ${{ maxLength: PROMPT_LINK_MAX_PROMPT_LENGTH.toLocaleString("en-US") }} characters, so Tempo did not open it.`,
      );
    case "prompt-only-hidden":
      return resolve(
        msg(
          "This prompt had only hidden characters, so it may be malicious. Tempo did not open it.",
        ),
      );
    case "unreadable-pull-request":
      return resolve(msg("This link names a pull request Tempo cannot read."));
    case "missing-prompt":
      return resolve(msg("This link has no prompt."));
    case "unreadable-repository":
      return resolve(msg("This link names a repository Tempo cannot read."));
  }
}

/** @public */
export function parseNewThreadLink(
  search: string,
  resolve: MessageResolver = bridgeResolver(),
): PromptLinkResult<NewThreadLink> {
  resolve = bridgeResolver(resolve);
  return parseNewThreadLinkWith(search, (error) => promptLinkErrorMessage(error, resolve));
}

/** @public */
export function parseThreadLinkPrompt(
  search: string,
  resolve: MessageResolver = bridgeResolver(),
): PromptLinkResult<LinkedPrompt | null> {
  resolve = bridgeResolver(resolve);
  return parseThreadLinkPromptWith(search, (error) => promptLinkErrorMessage(error, resolve));
}
