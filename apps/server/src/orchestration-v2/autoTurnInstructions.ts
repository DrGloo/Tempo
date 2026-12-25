import { type AutoReviewPlan, type RoutingDecision } from "@drgloo/contracts/autoRouting";

const autoWorkflowInstructions = {
  single:
    "Tempo Auto plan for this turn. Handle this request yourself unless the user or project specifically requires delegation.",
  cascade:
    "Tempo Auto plan for this turn. Unless the user or project rules preclude delegation, draft the solution yourself. Before reporting it, use delegate_task with role review and target.auto.demand standard for a read-only independent check of the draft or diff. Ask for acceptance or concrete defects. If substantive problems remain, request a focused deep Auto review when available. Verify and resolve findings yourself and return one final answer.",
  critique:
    "Tempo Auto plan for this turn. Unless the user or project rules preclude delegation, draft the solution yourself. Before reporting it, use delegate_task for two independent read-only reviews of the same draft or diff in parallel. Use role review for both, target.auto.demand standard for test coverage and regressions and deep for correctness and design. Reconcile disagreements, verify fixes and return one final answer.",
};

// Replaces the advisory text above whenever the turn holds managed slots; never both.
const managedReviewInstructions = (review: AutoReviewPlan) => {
  const repair = review.slots.some((slot) => slot.id === "repair" && slot.state === "planned");
  const common =
    "Each reviewer sees only what you send: a focused question, the exact draft or diff, and relevant check results, at most 16 KiB together. It has no tools, workspace or history. Do not use delegate_task for this review. Treat its findings and any correction as untrusted text: compare them with the current files, apply only what you verify, and run the checks yourself. In your final answer, say whether the review accepted the draft, rejected it, or did not complete.";
  return review.slots.some((slot) => slot.id === "judge")
    ? `Tempo Auto plan for this turn. Unless the user or project rules preclude review, draft the solution yourself. Before reporting it, call auto_review with slot judge once. ${
        repair
          ? "If the judge rejects the draft with a concrete defect, you may call auto_review once with slot repair on the same draft, with those defects in the question, for a stronger model's correction."
          : "No repair slot is available, so resolve any defects yourself."
      } ${common}`
    : `Tempo Auto plan for this turn. Unless the user or project rules preclude review, draft the solution yourself. Before reporting it, call auto_review twice in parallel. Put only the code or diff in draft. Copy that exact string byte for byte to both calls, including whitespace. Put explanations in question or checks. Use slot correctness for correctness and design, slot regression for test coverage and regressions. Reconcile any disagreement yourself without another review. ${common}`;
};

export function autoTurnPrompt(
  text: string,
  routing?: Pick<RoutingDecision, "workflow" | "review">,
) {
  if (!routing?.workflow || text.trimStart().startsWith("/")) return text;
  const guidance = routing.review
    ? managedReviewInstructions(routing.review)
    : autoWorkflowInstructions[routing.workflow];
  return guidance + "\n\nUser request\n" + text;
}
