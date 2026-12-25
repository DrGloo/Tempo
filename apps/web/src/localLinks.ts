import type { ThreadReferenceCopyTarget } from "@drgloo/client-runtime/thread-reference";
import { type ScopedThreadRef } from "@drgloo/contracts/environment";
import {
  buildNewThreadLink,
  promptLinkDeepLink,
  type PromptLinkRepository,
} from "@drgloo/shared/promptLinks";
import { formatThreadLink, THREAD_LINK_PROTOCOL } from "@drgloo/shared/threadLinks";

// Copied links never point at a hosted web app. A thread link uses Tempo's own `tempo-thread:`
// form, which any Tempo composer or message turns back into the thread; a prompt link opens the
// desktop app through its `tempo:` scheme.

/** The plain `tempo-thread:` address of a thread. */
function localThreadLinkHref(ref: ScopedThreadRef): string {
  return `${THREAD_LINK_PROTOCOL}://v2/${ref.environmentId}/${ref.threadId}`;
}

/** A Markdown link to the thread, labelled with its title. */
export function formatLocalThreadLink(ref: ScopedThreadRef, title: string): string {
  return formatThreadLink(ref, title);
}

/** A thread copy target whose plain text is the local thread link instead of a hosted one. */
export function withLocalThreadLink<T extends ThreadReferenceCopyTarget | null>(
  target: T,
  ref: ScopedThreadRef,
): T {
  return target !== null && target.kind === "thread"
    ? { ...target, value: localThreadLinkHref(ref) }
    : target;
}

// buildNewThreadLink needs an origin to build the path and query; only those are kept.
const PATH_BASE = "https://app.invalid";

/** A `tempo://new?prompt=…` link that opens the prompt as a draft in the desktop app. */
export function localPromptLink(input: {
  readonly prompt: string;
  readonly repository?: PromptLinkRepository | null;
  readonly provider?: string | null;
  readonly model?: string | null;
}): string {
  const url = new URL(buildNewThreadLink({ ...input, origin: PATH_BASE }));
  return promptLinkDeepLink(`${url.pathname}${url.search}`);
}
