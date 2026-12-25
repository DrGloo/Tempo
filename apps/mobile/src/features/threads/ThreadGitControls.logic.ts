import { splitsSurrogatePair } from "@drgloo/shared/assistantCitations";
import { sourceControlClients } from "@drgloo/client-runtime/source-control-clients";
import {
  linkedPullRequestMenuIcon as resolveLinkedPullRequestMenuIcon,
  MAX_LINKED_PR_SUBTITLE_LENGTH,
  truncateEnd,
} from "@drgloo/client-runtime/thread-pull-requests";
import type { VcsStatusResult } from "@drgloo/contracts/git";
import type { ThreadPullRequestLink } from "@drgloo/contracts/threadPullRequest";
import { mFallback, msg } from "gt-react-native";

import type { AppSymbolName, SFSymbol } from "../../components/ui/AppSymbol";
import type { MessageResolver } from "../../i18n/messages";
import { pullRequestStatus } from "../pull-requests/pullRequestStatus";

export function linkedPullRequestMenuIcon(
  link: ThreadPullRequestLink,
): Extract<AppSymbolName, SFSymbol> {
  return resolveLinkedPullRequestMenuIcon(link);
}

export function linkedPullRequestMenuSubtitle(
  link: ThreadPullRequestLink,
  resolve: MessageResolver = mFallback,
): string {
  if (link.snapshot === null) {
    return resolve(msg("Waiting for host state"));
  }
  return truncateEnd(
    `${pullRequestStatus(link.snapshot, resolve).label} · ${link.snapshot.title}`,
    MAX_LINKED_PR_SUBTITLE_LENGTH,
  );
}

export function compactMenuStatus(
  gitStatus: VcsStatusResult | null,
  resolve: MessageResolver = mFallback,
): string {
  if (!gitStatus) {
    return resolve(msg("Checking status"));
  }
  if (!gitStatus.isRepo) {
    return resolve(msg("Not a repo"));
  }

  const parts: string[] = [];
  if (gitStatus.hasWorkingTreeChanges) {
    const fileCount = gitStatus.workingTree.fileCount ?? gitStatus.workingTree.files.length;
    parts.push(
      resolve(
        msg("{count, plural, one {{count} changed} other {{count} changed}}", { count: fileCount }),
      ),
    );
  } else if (gitStatus.aheadCount === 0 && gitStatus.behindCount === 0) {
    parts.push(resolve(msg("Clean", { $context: "git working tree has no changes" })));
  }
  if (gitStatus.aheadCount > 0) {
    parts.push(
      resolve(
        msg("{count, plural, one {{count} ahead} other {{count} ahead}}", {
          count: gitStatus.aheadCount,
        }),
      ),
    );
  }
  if (gitStatus.behindCount > 0) {
    parts.push(
      resolve(
        msg("{count, plural, one {{count} behind} other {{count} behind}}", {
          count: gitStatus.behindCount,
        }),
      ),
    );
  }
  if (gitStatus.pr?.state === "open") {
    const { shortLabel } = sourceControlClients.get(
      gitStatus.sourceControlProvider?.kind,
    ).changeRequest;
    parts.push(`${shortLabel} #${gitStatus.pr.number}`);
  }

  return parts.join(" · ");
}

const REGIONAL_INDICATOR = /^\p{RI}$/u;
const EMOJI_SEQUENCE =
  /\p{Extended_Pictographic}[\p{Grapheme_Extend}\p{Emoji_Modifier}]*(?:\u200d\p{Extended_Pictographic}[\p{Grapheme_Extend}\p{Emoji_Modifier}]*)*/gu;

function splitsFlag(value: string, offset: number): boolean {
  let before = 0;
  while (REGIONAL_INDICATOR.test(value.slice(offset - 2 * before - 2, offset - 2 * before))) {
    before += 1;
  }
  return before % 2 === 1 && REGIONAL_INDICATOR.test(value.slice(offset, offset + 2));
}

function truncateMiddle(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }

  const headLength = Math.ceil((maxLength - 1) / 2);
  const tailStart = value.length - Math.floor((maxLength - 1) / 2);
  let headEnd = splitsSurrogatePair(value, headLength) ? headLength - 1 : headLength;
  let tailFrom = splitsSurrogatePair(value, tailStart) ? tailStart + 1 : tailStart;
  for (const match of value.matchAll(EMOJI_SEQUENCE)) {
    const start = match.index;
    if (start >= tailStart) break;
    const end = start + match[0].length;
    if (start < headLength && headLength < end) headEnd = start;
    if (tailStart < end) tailFrom = end;
  }
  if (/^\p{M}/u.test(value.slice(headEnd))) {
    headEnd = value.slice(0, headEnd).search(/\P{M}?\p{M}*$/u);
  }
  if (splitsFlag(value, headEnd)) headEnd -= 2;
  if (splitsFlag(value, tailFrom)) tailFrom += 2;
  const marks = /\p{M}*/uy;
  marks.lastIndex = tailFrom;
  marks.test(value);
  tailFrom = marks.lastIndex;
  return `${value.slice(0, headEnd)}…${value.slice(tailFrom)}`;
}

export function compactMenuBranchLabel(branch: string): string {
  return truncateMiddle(branch, 18);
}
