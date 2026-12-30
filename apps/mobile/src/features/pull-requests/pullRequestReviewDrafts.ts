import { pullRequestReviewKey } from "@drgloo/client-runtime/pull-request-review-drafts";
export { EMPTY_REVIEW_DRAFT } from "@drgloo/client-runtime/pull-request-review-drafts";
export { reviewDraftReplacement } from "@drgloo/client-runtime/pull-request-review-drafts";
export { clearSubmittedReview } from "@drgloo/client-runtime/pull-request-review-drafts";
export {
  decodeReviewDrafts,
  mergeRestoredReviewDrafts,
} from "@drgloo/client-runtime/pull-request-review-drafts";
import { type PullRequestReviewCommentDraft } from "@drgloo/contracts/pullRequest";
import * as Schema from "effect/Schema";
import { PullRequestReviewCommentDraft as CommentSchema } from "@drgloo/contracts/pullRequest";

export type PendingReviewComment = PullRequestReviewCommentDraft & {
  readonly id: string;
  readonly headSha: string;
  readonly code: string;
};
export type ReviewDraft = {
  readonly summary: string;
  readonly comment: string;
  readonly comments: readonly PendingReviewComment[];
};

export { pullRequestReviewKey };
export const ReviewDraftDocument = Schema.Struct({
  version: Schema.Literal(1),
  drafts: Schema.Record(
    Schema.String,
    Schema.Struct({
      summary: Schema.String,
      comment: Schema.String,
      comments: Schema.Array(
        Schema.Struct({
          ...CommentSchema.fields,
          id: Schema.String,
          headSha: Schema.String,
          code: Schema.String,
        }),
      ),
    }),
  ),
});
