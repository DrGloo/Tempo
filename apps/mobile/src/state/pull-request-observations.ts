import { useAtomValue } from "@effect/atom-react";
import { sourceControlClients } from "@drgloo/client-runtime/source-control-clients";
import { comparePullRequestSummaries } from "@drgloo/client-runtime/state/pull-requests";

type ObservedPullRequestStatus = Pick<
  PullRequestSummary,
  "state" | "isDraft" | "title" | "updatedAt"
>;

export function reconcileThreadPullRequestSnapshots(
  links: ReadonlyArray<ThreadPullRequestLink>,
  observed: (link: ThreadPullRequestLink) => ObservedPullRequestStatus | undefined,
): ReadonlyArray<ThreadPullRequestLink> {
  let changed = false;
  const next = links.map((link) => {
    const snapshot = link.snapshot;
    const answer = observed(link);
    if (snapshot === null || answer === undefined) return link;
    const saved = {
      state: snapshot.state,
      updatedAt: snapshot.updatedAt ?? "1970-01-01T00:00:00.000Z",
    };
    if (comparePullRequestSummaries(saved, answer) < 0) return link;
    const isDraft = answer.isDraft ?? snapshot.isDraft;
    if (
      answer.state === snapshot.state &&
      isDraft === snapshot.isDraft &&
      answer.title === snapshot.title
    ) {
      return link;
    }
    changed = true;
    return {
      ...link,
      snapshot: {
        ...snapshot,
        state: answer.state,
        isDraft,
        title: answer.title,
        updatedAt: answer.updatedAt,
      },
    };
  });
  return changed ? next : links;
}
import { threadPullRequestKeyOf } from "@drgloo/client-runtime/thread-pull-requests";
import type { EnvironmentId, PullRequestSummary, ThreadPullRequestLink } from "@drgloo/contracts";
import { Atom, type AtomRegistry } from "effect/reactivity";

import { rememberBounded } from "./thread-pr-presentation";

const MAX_OBSERVATIONS = 500;

// Keyed by the host's own URL, so checkout selectors and linked references meet on one entry.
const pullRequestObservationsAtom = Atom.make<ReadonlyMap<string, ObservedPullRequestStatus>>(
  new Map(),
).pipe(Atom.keepAlive, Atom.withLabel("mobile:pull-request-observations"));

const observationKey = (
  environmentId: EnvironmentId,
  link: Pick<ThreadPullRequestLink, "host" | "repository" | "number">,
) => JSON.stringify([environmentId, threadPullRequestKeyOf(link)]);

/** Records a host answer so linked rows, counts and badges show it over an older saved link. */
export function observePullRequestSummary(
  registry: AtomRegistry.AtomRegistry,
  environmentId: EnvironmentId,
  summary: PullRequestSummary,
): void {
  const link = sourceControlClients.parseChangeRequestUrl(summary.url)?.link;
  if (link === undefined) return;
  const key = observationKey(environmentId, link);
  const { state, isDraft, title, updatedAt } = summary;
  registry.update(pullRequestObservationsAtom, (current) => {
    const previous = current.get(key);
    // A late answer read before a merge must not reopen it.
    return previous !== undefined && comparePullRequestSummaries(previous, summary) < 0
      ? current
      : rememberBounded(current, key, { state, isDraft, title, updatedAt }, MAX_OBSERVATIONS);
  });
}

/** The thread's links with each saved snapshot overlaid by any newer host answer. */
export function useReconciledThreadPullRequests(
  environmentId: EnvironmentId | null,
  links: ReadonlyArray<ThreadPullRequestLink>,
): ReadonlyArray<ThreadPullRequestLink> {
  // Returns `links` itself when nothing applies, so unrelated answers do not re-render rows.
  return useAtomValue(pullRequestObservationsAtom, (observations) =>
    environmentId === null || observations.size === 0
      ? links
      : reconcileThreadPullRequestSnapshots(links, (link) =>
          observations.get(observationKey(environmentId, link)),
        ),
  );
}
