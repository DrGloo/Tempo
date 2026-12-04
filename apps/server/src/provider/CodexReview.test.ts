import { assert, it } from "@effect/vitest";

import { reviewTargetFromCommand, toCodexReviewTarget } from "./CodexReview.ts";

it("maps slash commands to App Server review targets", () => {
  assert.deepEqual(reviewTargetFromCommand({ text: "/review" }), { type: "uncommittedChanges" });
  assert.deepEqual(reviewTargetFromCommand({ text: " /REVIEW base main " }), {
    type: "baseBranch",
    branch: "main",
  });
  assert.deepEqual(reviewTargetFromCommand({ text: "/review commit abc123 Fix login" }), {
    type: "commit",
    sha: "abc123",
    title: "Fix login",
  });
  assert.deepEqual(reviewTargetFromCommand({ text: "/review custom focus on auth" }), {
    type: "custom",
    instructions: "focus on auth",
  });
  assert.deepEqual(reviewTargetFromCommand({ text: "/review look for races" }), {
    type: "custom",
    instructions: "look for races",
  });
  assert.isNull(
    reviewTargetFromCommand({
      text: "/review",
      attachments: [{ id: "a" }],
    }),
  );
});

it("preserves target shapes for the App Server request", () => {
  assert.deepEqual(toCodexReviewTarget({ type: "uncommittedChanges" }), {
    type: "uncommittedChanges",
  });
  assert.deepEqual(toCodexReviewTarget({ type: "baseBranch", branch: "develop" }), {
    type: "baseBranch",
    branch: "develop",
  });
  assert.deepEqual(toCodexReviewTarget({ type: "commit", sha: "deadbeef" }), {
    type: "commit",
    sha: "deadbeef",
  });
  assert.deepEqual(toCodexReviewTarget({ type: "commit", sha: "deadbeef", title: "Ship it" }), {
    type: "commit",
    sha: "deadbeef",
    title: "Ship it",
  });
  assert.deepEqual(toCodexReviewTarget({ type: "custom", instructions: "security" }), {
    type: "custom",
    instructions: "security",
  });
});
