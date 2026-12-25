// Pure state for approval and question modals, derived from the thread's pending requests.
import {
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2TurnItem,
  type OrchestrationV2UserInputQuestion,
} from "@drgloo/contracts/orchestrationV2";
import { type ProviderApprovalDecision } from "@drgloo/contracts/providerPolicy";

import { resolveQuestionAnswer } from "../codeSession.ts";
import type { TuiInputEvent } from "./inputParser.ts";
import type { TuiModalState } from "./layout.ts";

type KeyEvent = Extract<TuiInputEvent, { kind: "key" }>;

/** How long a freshly shown request ignores keys that would answer it. */
export const REQUEST_ARM_DELAY_MS = 600;

const APPROVAL_DECISIONS: ReadonlyArray<ProviderApprovalDecision> = [
  "accept",
  "acceptForSession",
  "decline",
  "cancel",
];

const APPROVAL_SHORTCUTS: Readonly<Record<string, ProviderApprovalDecision>> = {
  a: "accept",
  y: "accept",
  s: "acceptForSession",
  d: "decline",
  n: "decline",
  c: "cancel",
};

export type ApprovalKeyResult =
  | { readonly kind: "respond"; readonly decision: ProviderApprovalDecision }
  | { readonly kind: "select"; readonly selectedIndex: number }
  /** A decision key arrived too soon; the caller restarts the delay so typing never answers. */
  | { readonly kind: "too-soon" }
  | { readonly kind: "ignore" };

/** `selectedIndex` is -1 until the user moves to a choice, so Enter alone never approves. */
export function approvalKey(
  event: KeyEvent,
  selectedIndex: number,
  shownForMs: number,
): ApprovalKeyResult {
  const count = APPROVAL_DECISIONS.length;
  if (event.name === "up") {
    return { kind: "select", selectedIndex: selectedIndex <= 0 ? count - 1 : selectedIndex - 1 };
  }
  if (event.name === "down") {
    return { kind: "select", selectedIndex: (selectedIndex + 1) % count };
  }
  const decision =
    event.name === "return"
      ? APPROVAL_DECISIONS[selectedIndex]
      : event.name === "char" && event.ctrl !== true
        ? APPROVAL_SHORTCUTS[(event.str ?? "").toLowerCase()]
        : undefined;
  if (shownForMs < REQUEST_ARM_DELAY_MS) return { kind: "too-soon" };
  return decision === undefined ? { kind: "ignore" } : { kind: "respond", decision };
}

export interface QuestionDraft {
  readonly index: number;
  readonly cursor: number;
  readonly checked: ReadonlyArray<number>;
  readonly text: string;
  readonly typing: boolean;
  readonly answers: Readonly<Record<string, string | ReadonlyArray<string>>>;
}

export function questionDraft(
  questions: ReadonlyArray<OrchestrationV2UserInputQuestion>,
  index = 0,
  answers: QuestionDraft["answers"] = {},
): QuestionDraft {
  const question = questions[index];
  return {
    index,
    cursor: 0,
    checked: [],
    text: question?.initialAnswer ?? "",
    typing: question?.options.length === 0,
    answers,
  };
}

const hasCustomRow = (question: OrchestrationV2UserInputQuestion) =>
  question.options.length > 0 && question.allowCustomAnswer !== false;

export type QuestionKeyResult =
  | { readonly kind: "update"; readonly draft: QuestionDraft }
  | { readonly kind: "submit"; readonly answers: QuestionDraft["answers"] }
  | { readonly kind: "invalid"; readonly reason: string }
  | { readonly kind: "ignore" };

function advance(
  questions: ReadonlyArray<OrchestrationV2UserInputQuestion>,
  draft: QuestionDraft,
  selected: ReadonlyArray<number>,
): QuestionKeyResult {
  const question = questions[draft.index];
  if (question === undefined) return { kind: "ignore" };
  const answer = resolveQuestionAnswer(question, {
    selected,
    text: draft.typing ? draft.text : "",
  });
  if (answer.kind === "invalid") return { kind: "invalid", reason: answer.reason };
  const answers =
    answer.kind === "answer" ? { ...draft.answers, [question.id]: answer.value } : draft.answers;
  return draft.index + 1 < questions.length
    ? { kind: "update", draft: questionDraft(questions, draft.index + 1, answers) }
    : { kind: "submit", answers };
}

export function questionKey(
  questions: ReadonlyArray<OrchestrationV2UserInputQuestion>,
  draft: QuestionDraft,
  event: KeyEvent,
): QuestionKeyResult {
  const question = questions[draft.index];
  if (question === undefined) return { kind: "ignore" };
  const update = (patch: Partial<QuestionDraft>): QuestionKeyResult => ({
    kind: "update",
    draft: { ...draft, ...patch },
  });

  if (draft.typing) {
    if (event.name === "return") return advance(questions, draft, draft.checked);
    if (event.name === "backspace") {
      return draft.text.length === 0 && question.options.length > 0
        ? update({ typing: false })
        : update({ text: draft.text.slice(0, -1) });
    }
    return event.name === "char" && event.ctrl !== true
      ? update({ text: `${draft.text}${event.str ?? ""}` })
      : { kind: "ignore" };
  }

  const rows = question.options.length + (hasCustomRow(question) ? 1 : 0);
  if (event.name === "up") return update({ cursor: (draft.cursor - 1 + rows) % rows });
  if (event.name === "down") return update({ cursor: (draft.cursor + 1) % rows });
  const onOption = draft.cursor < question.options.length;
  if (event.name === "char" && event.str === " " && question.multiSelect === true && onOption) {
    const checked = draft.checked.includes(draft.cursor)
      ? draft.checked.filter((index) => index !== draft.cursor)
      : [...draft.checked, draft.cursor].toSorted((a, b) => a - b);
    return update({ checked });
  }
  if (event.name !== "return") return { kind: "ignore" };
  if (!onOption) return update({ typing: true });
  return advance(questions, draft, question.multiSelect === true ? draft.checked : [draft.cursor]);
}

export function questionModal(
  requestId: string,
  questions: ReadonlyArray<OrchestrationV2UserInputQuestion>,
  draft: QuestionDraft,
): Extract<TuiModalState, { kind: "question" }> {
  const question = questions[draft.index];
  const progress = questions.length > 1 ? `(${draft.index + 1}/${questions.length}) ` : "";
  const multi = question?.multiSelect === true && !draft.typing;
  const options =
    question === undefined || draft.typing
      ? []
      : [
          ...question.options.map((option, index) => ({
            label: multi
              ? `${draft.checked.includes(index) ? "[x]" : "[ ]"} ${option.label}`
              : option.label,
            description: option.description,
          })),
          ...(hasCustomRow(question) ? [{ label: "Type your own answer…" }] : []),
        ];
  return {
    kind: "question",
    requestId,
    question: `${progress}${question?.question ?? ""}${multi ? " (Space to select, Enter to send)" : ""}`,
    options,
    selectedIndex: draft.cursor,
    customInput: draft.text,
  };
}

/** The oldest pending request that can be shown: a question needs its turn item first. */
export function nextRequest(
  pending: ReadonlyMap<string, OrchestrationV2RuntimeRequest>,
  items: ReadonlyMap<string, OrchestrationV2TurnItem>,
  hidden: ReadonlySet<string>,
): OrchestrationV2RuntimeRequest | undefined {
  for (const request of pending.values()) {
    if (hidden.has(request.id) || request.responseCapability.type === "not_resumable") continue;
    if (request.kind === "user_input" && items.get(request.id)?.type !== "user_input_request") {
      continue;
    }
    return request;
  }
  return undefined;
}
