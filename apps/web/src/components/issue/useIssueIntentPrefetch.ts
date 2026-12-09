import { useIntentTarget } from "~/hooks/useIntentTarget";
import { issueEnvironment } from "~/state/issues";
import { useEnvironmentQuery } from "~/state/query";

import type { IssueRowTarget } from "./IssueRow";

/**
 * Reads the detail a row's panel will ask for once the pointer or focus rests on it, so the click
 * paints from it. The reference matches the one the panel builds from the opened surface.
 */
export function useIssueIntentPrefetch(isListed: (target: IssueRowTarget) => boolean) {
  const [target, setIntent] = useIntentTarget(isListed);
  useEnvironmentQuery(
    target === null
      ? null
      : issueEnvironment.detail({
          environmentId: target.environmentId,
          input: {
            projectId: target.projectId,
            tracker: target.tracker,
            ...(target.host ? { host: target.host.toLowerCase() } : {}),
            scope: target.scope,
            key: target.key,
          },
        }),
  );
  return setIntent;
}
