import type { PullRequestChangeBreakdown } from "@drgloo/contracts/pullRequest";
import { summarizeChangedFiles } from "@drgloo/shared/changedFileKind";
import type { ProviderFileStats } from "@drgloo/source-control-core/server/PullRequestProvider";

export function toChangeBreakdown(stats: ProviderFileStats): PullRequestChangeBreakdown {
  if (stats.truncated) return null;
  return summarizeChangedFiles(stats.files);
}
