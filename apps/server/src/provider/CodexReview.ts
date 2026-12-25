import {
  parseReviewCommand,
  type OrchestrationV2ReviewTarget,
} from "@drgloo/contracts/orchestrationV2";
import type * as CodexSchema from "effect-codex-app-server/schema";

export type CodexReviewTarget = CodexSchema.V2ReviewTarget;

export function reviewTargetFromCommand(message: {
  readonly text: string;
  readonly attachments?: ReadonlyArray<unknown> | undefined;
}): CodexReviewTarget | null {
  const target = parseReviewCommand(message);
  return target === null ? null : toCodexReviewTarget(target);
}

export function toCodexReviewTarget(target: OrchestrationV2ReviewTarget): CodexReviewTarget {
  switch (target.type) {
    case "uncommittedChanges":
      return { type: "uncommittedChanges" };
    case "baseBranch":
      return { type: "baseBranch", branch: target.branch };
    case "commit":
      return target.title === undefined
        ? { type: "commit", sha: target.sha }
        : { type: "commit", sha: target.sha, title: target.title };
    case "custom":
      return { type: "custom", instructions: target.instructions };
  }
}
