import {
  type OrchestrationV2TurnItem,
  type UserInputAttachmentAnswerPayload,
} from "@drgloo/contracts";
import { questionAnswerEntries } from "@drgloo/shared/questionAnswers";
import type { MessageResolver } from "@drgloo/shared/messageResolver";
import { mFallback, msg } from "gt-i18n";

export function userInputRequestQuestions(item: OrchestrationV2TurnItem | undefined) {
  return item?.type === "user_input_request" ? item.questions : undefined;
}

export function getQuestionAnswerHistory(
  answer: UserInputAttachmentAnswerPayload,
  questions: ReturnType<typeof userInputRequestQuestions>,
  resolve: MessageResolver = mFallback,
) {
  const entries = questionAnswerEntries(answer, questions).map(({ noneSelected, ...entry }) => ({
    ...entry,
    text: noneSelected ? resolve(msg("None selected")) : entry.text,
  }));
  const preview =
    entries
      .map((entry) => entry.text)
      .filter(Boolean)
      .join(" · ") ||
    entries.flatMap((entry) => entry.attachments.map((file) => file.name)).join(", ");
  return { entries, preview: preview.replace(/\s+/g, " ").trim() };
}

export function getQuestionTextPreview(answer: UserInputAttachmentAnswerPayload): string {
  return Object.values(answer.questionTextById ?? {})
    .map((text) => text.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" · ");
}
