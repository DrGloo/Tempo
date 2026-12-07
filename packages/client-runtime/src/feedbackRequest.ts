/** Product feedback was removed from Tempo. */
export type FeedbackRequest = never;
export function createFeedbackRequest(): never {
  throw new Error("Feedback is not available in Tempo");
}
