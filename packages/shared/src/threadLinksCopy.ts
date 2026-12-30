import type { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import type { ScopedThreadRef } from "@drgloo/contracts/environment";
import { mFallback, msg } from "gt-i18n";
import { type MessageResolver } from "./messageResolver.ts";

import {
  formatThreadLink,
  replaceThreadLinks,
  threadLinkCandidates,
  threadLinkLabelText,
  type ParsedThreadLinks,
  type ThreadLink,
} from "./threadLinks.ts";

/** @public */
export function unknownThreadLinkLabel(
  link: ThreadLink,
  messageEnvironmentId: EnvironmentId,
  resolve: MessageResolver = mFallback,
): string {
  return link.environmentId === null || link.environmentId === messageEnvironmentId
    ? resolve(msg("Thread no longer available"))
    : resolve(msg("Thread on another machine"));
}

/**
 * Writes each link with its thread's current title, a hosted link as a v2 link. A link `title`
 * cannot resolve becomes plain text, its written label or a neutral one, except a labeled v1
 * link, which may open elsewhere.
 */
export function relabelThreadLinks(
  markdown: string | ParsedThreadLinks,
  messageEnvironmentId: EnvironmentId,
  title: (ref: ScopedThreadRef, label: string | undefined) => string | undefined,
  resolve: MessageResolver = mFallback,
): string {
  return replaceThreadLinks(markdown, (written, label) => {
    // A title is plain text; the written label is Markdown, read as text so it is escaped once.
    const text = label === undefined ? undefined : threadLinkLabelText(label);
    for (const ref of threadLinkCandidates(written, messageEnvironmentId)) {
      const current = title(ref, text);
      if (current === undefined) continue;
      return formatThreadLink(
        { environmentId: written.environmentId, threadId: ref.threadId },
        current.trim() || text || ref.threadId,
      );
    }
    if (label !== undefined && written.environmentId === null) return undefined;
    return label?.trim() || unknownThreadLinkLabel(written, messageEnvironmentId, resolve);
  });
}
