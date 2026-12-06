// Sending while a run is active, the queue, attachments and model options in the TUI.
import type {
  ModelSelection,
  OrchestrationV2ThreadProjection,
  ServerProvider,
  ThreadId,
} from "@drgloo/contracts";
import * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";

import type { CodeServerConnection } from "../codeClient.ts";
import {
  applyModelOption,
  dispatchQueueAction,
  inspectAttachment,
  modelOptionChoices,
  planDispatchMode,
  planQueueAction,
  queueState,
  resolveAttachPath,
  uploadAttachment,
  type ModelOptionChoice,
  type PendingAttachment,
} from "../codeConversation.ts";
import { sendMessage, type CodeCliError } from "../codeSession.ts";
import { optionsModal, type ListModal } from "./modals.ts";

export type ConversationCommand =
  | { readonly type: "attach"; readonly path: string }
  | { readonly type: "detach"; readonly target: string }
  | { readonly type: "send"; readonly mode: "queue" | "steer"; readonly text: string }
  | { readonly type: "promote" | "unqueue"; readonly position: number | undefined }
  | { readonly type: "options"; readonly reasoningOnly: boolean; readonly value: string }
  | { readonly type: "invalid"; readonly message: string };

/** Commands only the full-screen interface has; undefined leaves the input to the shared parser. */
export function parseConversationCommand(input: string): ConversationCommand | undefined {
  const match = /^\/([a-z-]+)(?:\s+([\s\S]*))?$/i.exec(input.trim());
  if (match === null) return undefined;
  const name = match[1]!.toLowerCase();
  const rest = (match[2] ?? "").trim();
  switch (name) {
    case "attach":
      return rest
        ? { type: "attach", path: rest }
        : { type: "invalid", message: "Usage: /attach <path>" };
    case "detach":
      return { type: "detach", target: rest };
    case "queue":
    case "steer":
      return rest
        ? { type: "send", mode: name, text: rest }
        : { type: "invalid", message: `Usage: /${name} <message>` };
    case "promote":
    case "unqueue":
      if (rest && !/^[1-9]\d*$/.test(rest)) {
        return { type: "invalid", message: `Usage: /${name} [number]` };
      }
      return { type: name, position: rest ? Number(rest) : undefined };
    case "effort":
      return { type: "options", reasoningOnly: true, value: rest };
    case "options":
      return { type: "options", reasoningOnly: false, value: "" };
    default:
      return undefined;
  }
}

const formatSize = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const QUEUE_ROWS = 3;

/** The lines above the composer: what is queued and what the next message carries. */
function trayLines(
  projection: OrchestrationV2ThreadProjection | undefined,
  attachments: ReadonlyArray<PendingAttachment>,
): ReadonlyArray<string> {
  const lines: Array<string> = [];
  const queue = projection === undefined ? undefined : queueState(projection);
  if (queue !== undefined && queue.queuedRuns.length > 0) {
    lines.push(
      `Queued ${queue.queuedRuns.length}${queue.isHeld ? " (held)" : ""} · /promote [n] sends now · /unqueue [n] cancels`,
    );
    for (const [index, item] of queue.queuedRuns.slice(0, QUEUE_ROWS).entries()) {
      const files = item.attachments.length > 0 ? ` [${item.attachments.length} attached]` : "";
      lines.push(`  ${index + 1}. ${item.text.slice(0, 200).replaceAll("\n", " ")}${files}`);
    }
    const hidden = queue.queuedRuns.length - QUEUE_ROWS;
    if (hidden > 0) lines.push(`  +${hidden} more`);
  }
  if (attachments.length > 0) {
    const names = attachments
      .map((item, index) => `${index + 1}. ${item.name} (${formatSize(item.sizeBytes)})`)
      .join(" · ");
    lines.push(`Attached: ${names} · /detach [n] removes`);
  }
  return lines;
}

export function createConversation(ui: {
  readonly connection: CodeServerConnection;
  readonly threadId: () => ThreadId;
  readonly cwd: () => string;
  readonly projection: () => OrchestrationV2ThreadProjection | undefined;
  readonly running: () => boolean;
  /** Called around a send that starts a turn, so the transcript can show it as working. */
  readonly sending: (active: boolean) => void;
  readonly restoreInput: (text: string) => void;
  readonly showToast: (text: string, tone: "info" | "success" | "warning" | "error") => void;
  readonly providers: () => ReadonlyArray<ServerProvider>;
  readonly selection: () => ModelSelection;
  readonly applySelection: (selection: ModelSelection) => Effect.Effect<void, CodeCliError>;
  readonly openList: (modal: ListModal) => void;
  /** Sends through the caller, which reconnects a lost subscription first. */
  readonly dispatch: (
    text: string,
    mode: "queue" | "steer",
  ) => Effect.Effect<void, CodeCliError, Scope.Scope>;
  readonly render: () => void;
}) {
  // Unsent attachments stay with the thread they were added to.
  const drafts = new Map<ThreadId, ReadonlyArray<PendingAttachment>>();
  const attached = () => drafts.get(ui.threadId()) ?? [];

  const send = Effect.fn("cli.code.tui.send")(function* (
    text: string,
    options?: { readonly alternate?: boolean; readonly mode?: "queue" | "steer" },
  ) {
    const threadId = ui.threadId();
    const running = ui.running();
    const planned = planDispatchMode({
      projection: ui.projection(),
      running,
      alternate: options?.alternate === true,
    });
    const requested = running ? options?.mode : undefined;
    const canSteer =
      requested !== "steer" ||
      planDispatchMode({ projection: ui.projection(), running, alternate: false }) !== "queue";
    const mode = requested === undefined ? planned : canSteer ? requested : "queue";
    const files = drafts.get(threadId) ?? [];
    drafts.delete(threadId);
    if (!running) ui.sending(true);
    ui.render();
    yield* Effect.gen(function* () {
      const attachments = yield* Effect.forEach(files, (file) =>
        uploadAttachment(ui.connection, file),
      );
      yield* sendMessage(ui.connection, threadId, text, { attachments, mode });
    }).pipe(
      Effect.tapError(() =>
        Effect.sync(() => {
          drafts.set(threadId, [...files, ...(drafts.get(threadId) ?? [])]);
          if (ui.threadId() === threadId) ui.restoreInput(text);
        }),
      ),
      Effect.ensuring(
        Effect.sync(() => {
          if (!running) ui.sending(false);
          ui.render();
        }),
      ),
    );
    if (!canSteer)
      ui.showToast("This turn cannot be steered, so the message is queued.", "warning");
    else if (mode === "queue") ui.showToast("Queued for after this turn.", "success");
    else if (mode === "steer") ui.showToast("Steering the running turn.", "success");
  });

  const attach = Effect.fn("cli.code.tui.attach")(function* (input: string) {
    const threadId = ui.threadId();
    const attachment = yield* inspectAttachment(
      resolveAttachPath(input, ui.cwd()),
      drafts.get(threadId) ?? [],
    );
    drafts.set(threadId, [...(drafts.get(threadId) ?? []), attachment]);
    ui.showToast(`Attached ${attachment.name}`, "success");
  });

  const detach = (target: string) => {
    const files = attached();
    const index = /^\d+$/.test(target) ? Number(target) - 1 : -1;
    if (target !== "" && target !== "all" && files[index] === undefined) {
      return ui.showToast("Usage: /detach [number]", "warning");
    }
    drafts.set(
      ui.threadId(),
      target === "" || target === "all" ? [] : files.filter((_, position) => position !== index),
    );
    ui.render();
  };

  const queue = Effect.fn("cli.code.tui.queue")(function* (
    action: "promote" | "cancel",
    position?: number,
  ) {
    const projection = ui.projection();
    if (projection === undefined) return ui.showToast("The thread is still loading.", "warning");
    const planned = planQueueAction(projection, action, position);
    if ("error" in planned) return ui.showToast(planned.error, "warning");
    yield* dispatchQueueAction(ui.connection, ui.threadId(), planned);
    ui.showToast(action === "cancel" ? "Queued message cancelled." : "Sending it now.", "success");
  });

  const openOptions = (reasoningOnly: boolean) => {
    const choices = modelOptionChoices(ui.providers(), ui.selection(), reasoningOnly);
    if (choices.length === 0) {
      return ui.showToast(
        reasoningOnly ? "This model has no effort setting." : "This model has no options.",
        "warning",
      );
    }
    ui.openList(optionsModal(choices, ui.selection().model));
  };

  const applyOption = Effect.fn("cli.code.tui.applyOption")(function* (choice: ModelOptionChoice) {
    yield* ui.applySelection(applyModelOption(ui.providers(), ui.selection(), choice));
    ui.showToast(choice.label, "success");
  });

  const handle = Effect.fn("cli.code.tui.conversationCommand")(function* (
    command: ConversationCommand,
  ) {
    switch (command.type) {
      case "attach":
        return yield* attach(command.path);
      case "detach":
        return detach(command.target);
      case "send":
        return yield* ui.dispatch(command.text, command.mode);
      case "promote":
        return yield* queue("promote", command.position);
      case "unqueue":
        return yield* queue("cancel", command.position);
      case "options": {
        if (command.value === "") return openOptions(command.reasoningOnly);
        const wanted = command.value.toLowerCase();
        const choice = modelOptionChoices(ui.providers(), ui.selection(), true).find(
          (entry) =>
            String(entry.value).toLowerCase() === wanted ||
            entry.label.toLowerCase().endsWith(`: ${wanted}`),
        );
        if (choice === undefined) {
          return ui.showToast(`Unknown effort '${command.value}'.`, "error");
        }
        return yield* applyOption(choice);
      }
      case "invalid":
        return ui.showToast(command.message, "error");
    }
  });

  return {
    send,
    handle,
    openOptions,
    applyOption,
    queue,
    attachments: attached,
    tray: () => trayLines(ui.projection(), attached()),
  };
}
