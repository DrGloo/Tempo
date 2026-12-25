export { savedPullRequestStack } from "@drgloo/client-runtime/pull-request-stack";
export { pullRequestLayerParams } from "@drgloo/client-runtime/pull-request-stack";
export { singlePullRequestMergeAllowed } from "@drgloo/client-runtime/pull-request-stack";

import type { ChangeRequestTerminology } from "@drgloo/client-runtime/source-control-clients";
import type { PullRequestStack } from "@drgloo/contracts/pullRequest";
import { msg } from "gt-react-native";
import { m } from "../../i18n/messages";

import type { MessageResolver } from "../../i18n/messages";
import { changeRequestTermKind } from "../../lib/changeRequestTerm";

export function pullRequestStackMerge(
  stack: PullRequestStack,
  number: number,
  terminology: ChangeRequestTerminology,
  resolve: MessageResolver = m,
) {
  const term = changeRequestTermKind(terminology);
  const position = stack.layers.findIndex((layer) => layer.number === number);
  const layers = stack.layers.slice(0, position + 1).filter((layer) => layer.state !== "merged");
  const heads = layers.flatMap((layer) =>
    layer.headSha ? [{ number: layer.number, headSha: layer.headSha }] : [],
  );
  const reason =
    position < 0
      ? resolve(
          msg(
            "This {term, select, mr {merge request} cr {change request} other {pull request}} is no longer in the stack. Refresh it.",
            { term },
          ),
        )
      : stack.layers[position]?.state !== "open" || layers.length === 0
        ? resolve(
            msg(
              "There are no open layers to merge through this {term, select, mr {merge request} cr {change request} other {pull request}}.",
              { term },
            ),
          )
        : layers.some((layer) => layer.state !== "open")
          ? resolve(msg("Reopen the closed layers before merging this stack."))
          : layers.some((layer) => layer.isDraft)
            ? resolve(msg("Mark every layer being merged ready for review."))
            : heads.length !== layers.length
              ? resolve(msg("Refresh the stack to load its latest revisions before merging."))
              : null;
  return { position: position + 1, layers, heads, reason };
}

export function pullRequestStackMergeLabel(
  label: string,
  count: number,
  number: number,
  resolve: MessageResolver = m,
) {
  return resolve(
    msg(
      "{count, plural, one {{label}, {count} stack layer through '#'{number}} other {{label}, {count} stack layers through '#'{number}}}",
      { label, count, number },
    ),
  );
}

/** Saved membership supplies navigation while offline, never revisions for a merge. */

/** The list summary describes the layer it was opened from, so another layer's route drops it. */
