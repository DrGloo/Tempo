// The approval or question currently asked of the user, and the keys that answer it.
import type { OrchestrationV2RuntimeRequest } from "@drgloo/contracts";

import type { respondToRequest } from "../codeSession.ts";
import type { TuiInputEvent } from "./inputParser.ts";
import type { TuiModalState } from "./layout.ts";
import {
  approvalKey,
  questionDraft,
  questionKey,
  questionModal,
  REQUEST_ARM_DELAY_MS,
} from "./requests.ts";
import type { createThreadView } from "./threadView.ts";

export type RequestResponse = Parameters<typeof respondToRequest>[3];

export function createRequestController(ui: {
  readonly view: ReturnType<typeof createThreadView>;
  readonly now: () => number;
  readonly render: () => void;
  readonly requestExit: () => void;
  readonly showToast: (text: string) => void;
  readonly respond: (
    requestId: OrchestrationV2RuntimeRequest["id"],
    response: RequestResponse,
  ) => void;
}) {
  const { view, now, render } = ui;
  let shown: { id: string; since: number; selectedIndex: number } | undefined;

  /** The oldest pending request as a modal; the arming delay restarts for each new one. */
  const modal = (): TuiModalState | undefined => {
    const request = view.request();
    if (request === undefined) {
      shown = undefined;
      return undefined;
    }
    if (shown?.id !== request.id) shown = { id: request.id, since: now(), selectedIndex: -1 };
    const item = view.requestItem(request.id);
    if (item?.type === "user_input_request") {
      const draft = view.questionDrafts.get(request.id) ?? questionDraft(item.questions);
      return questionModal(request.id, item.questions, draft);
    }
    return {
      kind: "approval",
      requestId: request.id,
      requestKind: request.kind,
      prompt:
        (item?.type === "approval_request" ? (item.prompt ?? item.reason) : undefined) ??
        `Allow ${request.kind}?`,
      selectedIndex: shown.selectedIndex,
    };
  };

  const handleKey = (event: Extract<TuiInputEvent, { kind: "key" }>) => {
    const request = view.request();
    if (request === undefined || shown?.id !== request.id) return render();
    if (event.ctrl === true && event.str === "q") return ui.requestExit();
    if (event.name === "escape" || (event.ctrl === true && event.str === "c")) {
      view.dismiss(request.id);
      return ui.showToast("Request still pending. Type /pending to reopen it.");
    }
    const shownFor = now() - shown.since;
    const item = view.requestItem(request.id);
    if (item?.type === "user_input_request") {
      if (event.name === "return" && shownFor < REQUEST_ARM_DELAY_MS) return;
      const draft = view.questionDrafts.get(request.id) ?? questionDraft(item.questions);
      const result = questionKey(item.questions, draft, event);
      if (result.kind === "invalid") return ui.showToast(result.reason);
      if (result.kind === "update") view.questionDrafts.set(request.id, result.draft);
      if (result.kind === "submit") return ui.respond(request.id, { answers: result.answers });
      return render();
    }
    const result = approvalKey(event, shown.selectedIndex, shownFor);
    if (result.kind === "too-soon") shown.since = now();
    if (result.kind === "select") shown.selectedIndex = result.selectedIndex;
    if (result.kind === "respond") return ui.respond(request.id, { decision: result.decision });
    render();
  };

  const paste = (text: string) => {
    const request = view.request();
    const item = request === undefined ? undefined : view.requestItem(request.id);
    if (request === undefined || item?.type !== "user_input_request") return;
    const draft = view.questionDrafts.get(request.id) ?? questionDraft(item.questions);
    if (draft.typing) {
      view.questionDrafts.set(request.id, { ...draft, text: `${draft.text}${text}` });
    }
  };

  return {
    modal,
    handleKey,
    paste,
    /** Forgets what was shown, so a covered request re-arms when it appears again. */
    hide: () => {
      shown = undefined;
    },
  };
}
