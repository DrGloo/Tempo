export { pullRequestViewMatches } from "@drgloo/client-runtime/pull-request-list";
import type { Preferences, PullRequestSavedView } from "../../persistence/mobile-preferences";

export type PullRequestSavedViewScope = Pick<
  PullRequestSavedView,
  "environmentId" | "controls" | "query"
>;

/** Apply environment and controls in one preference write, retaining other environments' controls. */
export function pullRequestSavedViewPreferences(current: Preferences, view: PullRequestSavedView) {
  return {
    pullRequestListFilters: {
      environmentId: view.environmentId,
      controls: {
        ...current.pullRequestListFilters?.controls,
        [view.environmentId ?? ""]: view.controls,
      },
    },
  };
}
