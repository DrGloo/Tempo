// Streams one turn of the plain REPL, answering approvals and questions along the way.
import { type ProjectId, type ThreadId } from "@drgloo/contracts/baseSchemas";
import {
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2ThreadStreamItem,
  type OrchestrationV2TurnItem,
} from "@drgloo/contracts/orchestrationV2";
import { type ProviderApprovalDecision } from "@drgloo/contracts/providerPolicy";
import { type ServerProvider } from "@drgloo/contracts/server";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";

import type { CodeServerConnection } from "./codeClient.ts";
import {
  type AnsiPalette,
  formatSubagentUpdate,
  formatTurnItemActivity,
} from "./codeFormatting.ts";
import {
  StreamingMarkdownRenderer,
  TerminalSpinner,
  formatTurnFooter,
  renderMarkdownBlock,
} from "./codeRender.ts";
import type { PromptReader } from "./codeReplReader.ts";
import {
  applyDeltaFrame,
  followThread,
  isTerminalRunStatus,
  loadThread,
  parseQuestionReply,
  respondToRequest,
  sendMessage,
  stopThread,
  type CodeThreadState,
  type FrameSignal,
  type ListedThread,
} from "./codeSession.ts";
import { sanitizeSingleLine, sanitizeTerminalText } from "./tui/screen.ts";

type UserInputItem = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;

export interface ReplSession {
  readonly connection: CodeServerConnection;
  readonly project: {
    readonly id: ProjectId;
    readonly title: string;
    readonly workspaceRoot: string;
  };
  readonly ansi: AnsiPalette;
  readonly output: NodeJS.WriteStream;
  readonly isInteractive: boolean;
  readonly reader: PromptReader | undefined;
  providers: ReadonlyArray<ServerProvider>;
  thread: CodeThreadState;
  rootThreadId: ThreadId;
  delegatedIds: Array<ThreadId>;
  listedThreads: ReadonlyArray<ListedThread>;
}

export const printError = (session: ReplSession, message: string) => {
  session.output.write(`${session.ansi.red(sanitizeTerminalText(message))}\n`);
};

const APPROVAL_REPLIES: Readonly<Record<string, ProviderApprovalDecision>> = {
  a: "accept",
  y: "accept",
  accept: "accept",
  yes: "accept",
  s: "acceptForSession",
  session: "acceptForSession",
  d: "decline",
  n: "decline",
  decline: "decline",
  no: "decline",
  c: "cancel",
  cancel: "cancel",
};

const promptApproval = Effect.fn("cli.code.repl.promptApproval")(function* (
  session: ReplSession,
  reader: PromptReader,
  request: OrchestrationV2RuntimeRequest,
  item: OrchestrationV2TurnItem | undefined,
) {
  const { ansi, output } = session;
  const detail = item?.type === "approval_request" ? (item.prompt ?? item.reason) : undefined;
  output.write(
    `\n${ansi.yellow("⚠ Approval required")} ${ansi.dim(`(${request.kind})`)}: ${sanitizeTerminalText(detail ?? request.kind)}\n`,
  );
  for (;;) {
    const reply = yield* reader.question(
      `${ansi.yellow("[a]")} Accept  ${ansi.cyan("[s]")} Session  ${ansi.red("[d]")} Decline  ${ansi.dim("[c]")} Cancel > `,
      { discardTyped: true },
    );
    if (reply === null) return undefined;
    const decision = APPROVAL_REPLIES[reply.trim().toLowerCase()];
    if (decision !== undefined) return { decision };
  }
});

const promptAnswers = Effect.fn("cli.code.repl.promptAnswers")(function* (
  session: ReplSession,
  reader: PromptReader,
  item: UserInputItem,
) {
  const { ansi, output } = session;
  const answers: Record<string, string | ReadonlyArray<string>> = {};
  output.write(`\n${ansi.cyan("? Agent question:")}\n`);
  for (const question of item.questions) {
    output.write(`  ${ansi.bold(sanitizeTerminalText(question.question))}\n`);
    question.options.forEach((option, index) => {
      const description = option.description
        ? ansi.dim(` - ${sanitizeSingleLine(option.description)}`)
        : "";
      output.write(`    [${index + 1}] ${sanitizeSingleLine(option.label)}${description}\n`);
    });
    if (question.multiSelect === true) {
      output.write(ansi.dim("  Choose any number, for example 1,3.\n"));
    }
    for (;;) {
      const reply = yield* reader.question(`  ${ansi.cyan(">")} `, { discardTyped: true });
      if (reply === null) return undefined;
      const answer = parseQuestionReply(question, reply);
      if (answer.kind === "invalid") {
        output.write(`  ${ansi.yellow(answer.reason)}\n`);
        continue;
      }
      if (answer.kind === "answer") answers[question.id] = answer.value;
      break;
    }
  }
  return { answers };
});

/** Asks and sends one response. Returns false while the request is still unanswered. */
const answerRequest = Effect.fn("cli.code.repl.answerRequest")(function* (
  session: ReplSession,
  reader: PromptReader,
  threadId: ThreadId,
  request: OrchestrationV2RuntimeRequest,
  item: OrchestrationV2TurnItem | undefined,
) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response =
      item?.type === "user_input_request"
        ? yield* promptAnswers(session, reader, item)
        : yield* promptApproval(session, reader, request, item);
    if (response === undefined) return false;
    const sent = yield* respondToRequest(session.connection, threadId, request.id, response).pipe(
      Effect.result,
    );
    if (Result.isSuccess(sent)) return true;
    printError(session, sent.failure.message);
  }
  return false;
});

type TurnOutcome =
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "rolled_back"
  | "needs-input"
  | "disconnected"
  | "detached";

function activityLabel(item: OrchestrationV2TurnItem): string | undefined {
  switch (item.type) {
    case "reasoning":
      return "Thinking…";
    case "file_change":
      return `Editing ${item.fileName}…`;
    case "command_execution":
      return "Running command…";
    case "dynamic_tool":
      return `Running ${item.toolName ?? "tool"}…`;
    case "file_search":
    case "web_search":
      return `Running ${item.type}…`;
    case "subagent":
      return `Delegating to ${item.providerInstanceId}…`;
    default:
      return undefined;
  }
}

/** Follows the active thread until a run ends, sending `send` first when given. */
export const streamTurn = Effect.fn("cli.code.repl.streamTurn")(function* (
  session: ReplSession,
  send?: string,
) {
  const { connection, ansi, output, reader } = session;
  const { threadId, modelSelection } = session.thread;
  const startedAt = yield* Clock.currentTimeMillis;
  const spinner = new TerminalSpinner(session.isInteractive, ansi, output);
  const done = yield* Deferred.make<TurnOutcome>();
  const ready = yield* Deferred.make<void>();

  const texts = new Map<string, string>();
  const printedKeys = new Set<string>();
  const items = new Map<string, OrchestrationV2TurnItem>();
  const requests = new Map<string, OrchestrationV2RuntimeRequest>();
  const handledRequestIds = new Set<string>();
  const priorRunIds = new Set<string>();
  const toolItemIds = new Set<string>();
  const fileEditItemIds = new Set<string>();
  let trackedRunId: string | undefined;
  let sawSnapshot = false;
  let printedReply = false;

  const write = (chunk: string) => {
    spinner.clear();
    output.write(chunk);
  };
  let markdown = new StreamingMarkdownRenderer(ansi, write);
  const flushMarkdown = () => {
    if (!markdown.wroteAnything) return;
    markdown.finish();
    markdown = new StreamingMarkdownRenderer(ansi, write);
  };
  const pushReply = (chunk: string) => {
    spinner.clear();
    markdown.push(chunk);
    printedReply = true;
  };
  const printOnce = (key: string, text: string) => {
    if (printedKeys.has(key)) return;
    printedKeys.add(key);
    flushMarkdown();
    write(text);
  };

  const finish = (outcome: TurnOutcome) => Deferred.succeed(done, outcome);

  const handleRequests = Effect.fnUntraced(function* () {
    for (const request of requests.values()) {
      if (handledRequestIds.has(request.id)) continue;
      if (request.responseCapability.type === "not_resumable") continue;
      const item = items.get(request.id);
      // A question can only be asked once its turn item arrives.
      if (request.kind === "user_input" && item?.type !== "user_input_request") continue;
      handledRequestIds.add(request.id);
      spinner.stop();
      flushMarkdown();
      if (reader === undefined) {
        output.write(
          `${ansi.yellow("⚠ The agent needs input")} (${request.kind}). Open thread ${threadId} in Tempo to respond.\n`,
        );
        yield* finish("needs-input");
        return;
      }
      const answered = yield* answerRequest(session, reader, threadId, request, item);
      if (!answered) handledRequestIds.delete(request.id);
      spinner.start("Continuing…");
    }
  });

  const trackRequest = (request: OrchestrationV2RuntimeRequest) => {
    if (request.status === "pending") requests.set(request.id, request);
    else requests.delete(request.id);
  };

  const trackItem = (item: OrchestrationV2TurnItem) => {
    if (item.type === "approval_request" || item.type === "user_input_request") {
      items.set(item.requestId, item);
    }
    if (item.type === "proposed_plan") texts.set(item.id, item.markdown);
  };

  const printPlan = (id: string, plan: string) => {
    if (plan.trim().length === 0) return;
    printOnce(
      `plan:${id}`,
      `\n${ansi.bold(ansi.cyan("Proposed Plan"))}\n${renderMarkdownBlock(plan, ansi)}`,
    );
  };

  const printItem = (item: OrchestrationV2TurnItem) => {
    trackItem(item);
    if (item.type === "assistant_message" || item.type === "user_message") return;
    if (item.type === "proposed_plan") {
      if (!item.streaming) printPlan(item.id, item.markdown);
      return;
    }
    if (item.type === "file_change") fileEditItemIds.add(item.id);
    if (
      item.type === "file_change" ||
      item.type === "command_execution" ||
      item.type === "dynamic_tool" ||
      item.type === "file_search" ||
      item.type === "web_search"
    ) {
      toolItemIds.add(item.id);
    }
    const label = activityLabel(item);
    if (label !== undefined) spinner.update(label);
    const line = formatTurnItemActivity(item, ansi);
    if (line !== undefined) printOnce(`${item.id}:${item.status}`, `${line}\n`);
  };

  const printMessage = (id: string, text: string) => {
    const printed = texts.get(id)?.length ?? 0;
    if (text.length > printed) pushReply(text.slice(printed));
    texts.set(id, text);
  };

  const finishRun = Effect.fnUntraced(function* (
    status: Exclude<TurnOutcome, "needs-input" | "disconnected" | "detached">,
  ) {
    spinner.stop();
    flushMarkdown();
    if (status === "completed" && !printedReply) {
      const projection = yield* loadThread(connection, threadId).pipe(Effect.option);
      const reply = Option.isSome(projection)
        ? projection.value.messages.findLast(
            (message) => message.role === "assistant" && message.runId === trackedRunId,
          )
        : undefined;
      if (reply !== undefined && reply.text.trim().length > 0) {
        output.write(renderMarkdownBlock(reply.text.trim(), ansi));
      }
    }
    if (status === "failed") {
      output.write(`${ansi.red("✗ Run failed.")}\n`);
    } else if (status !== "completed") {
      output.write(`${ansi.yellow(`⏹ Run ${status}.`)}\n`);
    } else if (session.isInteractive) {
      const footer = formatTurnFooter(
        {
          provider: modelSelection.instanceId,
          model: modelSelection.model,
          durationMs: (yield* Clock.currentTimeMillis) - startedAt,
          toolCount: toolItemIds.size,
          fileEditCount: fileEditItemIds.size,
          activeDelegatedCount: session.delegatedIds.length,
        },
        ansi,
      );
      output.write(`\n${footer}\n`);
    }
    yield* finish(status);
  });

  const trackRun = Effect.fnUntraced(function* (run: {
    readonly id: string;
    readonly status: string;
  }) {
    if (trackedRunId === undefined && !priorRunIds.has(run.id)) {
      trackedRunId = run.id;
      spinner.start("Thinking…");
    }
    if (run.id === trackedRunId && isTerminalRunStatus(run.status)) {
      yield* finishRun(run.status as Parameters<typeof finishRun>[0]);
    }
  });

  const applySnapshot = Effect.fnUntraced(function* (
    frame: Extract<OrchestrationV2ThreadStreamItem, { kind: "snapshot" }>,
  ) {
    const { projection } = frame;
    for (const request of projection.runtimeRequests) trackRequest(request);
    if (!sawSnapshot) {
      sawSnapshot = true;
      for (const message of projection.messages) texts.set(message.id, message.text);
      for (const item of projection.turnItems) {
        trackItem(item);
        printedKeys.add(`${item.id}:${item.status}`);
      }
      if (send !== undefined) {
        for (const run of projection.runs) priorRunIds.add(run.id);
      } else {
        trackedRunId = projection.runs.find((run) => !isTerminalRunStatus(run.status))?.id;
        if (trackedRunId === undefined) yield* finish("completed");
        else spinner.start("Running…");
      }
      return;
    }
    // A resync after a gap: print what was missed.
    for (const message of projection.messages) {
      if (message.role === "assistant" && message.runId === trackedRunId) {
        printMessage(message.id, message.text);
      }
    }
    for (const item of projection.turnItems) {
      if (item.runId === trackedRunId) printItem(item);
    }
    const run = projection.runs.find((entry) => entry.id === trackedRunId);
    if (run !== undefined) yield* trackRun(run);
  });

  const applyEvent = Effect.fnUntraced(function* (
    event: Extract<OrchestrationV2ThreadStreamItem, { kind: "event" }>["event"],
  ) {
    switch (event.type) {
      case "run.created":
      case "run.updated":
        yield* trackRun(event.payload);
        break;
      case "message.updated": {
        const message = event.payload;
        if (message.role !== "assistant") break;
        printMessage(message.id, message.text);
        if (!message.streaming) flushMarkdown();
        break;
      }
      case "turn-item.updated":
        printItem(event.payload);
        break;
      case "subagent.updated": {
        const subagent = event.payload;
        printOnce(
          `sub:${subagent.id}:${subagent.status}`,
          `${formatSubagentUpdate(subagent, ansi)}\n`,
        );
        break;
      }
      case "runtime-request.updated":
        trackRequest(event.payload);
        break;
      default:
        break;
    }
  });

  const handleFrame = Effect.fnUntraced(function* (frame: OrchestrationV2ThreadStreamItem) {
    if (frame.kind === "snapshot") yield* applySnapshot(frame);
    if (frame.kind === "event") yield* applyEvent(frame.event);
    if (frame.kind === "text-delta") {
      const delta = applyDeltaFrame(texts, frame);
      if (delta?.result.kind === "gap") return "resync" satisfies FrameSignal;
      if (delta?.target === "message") {
        if (delta.result.kind === "append") pushReply(delta.result.chunk);
        if (delta.done) flushMarkdown();
      } else if (delta !== undefined && delta.done) {
        printPlan(delta.id, texts.get(delta.id) ?? "");
      }
    }
    if (!(yield* Deferred.isDone(done))) yield* handleRequests();
    if (sawSnapshot) yield* Deferred.succeed(ready, undefined);
    return ((yield* Deferred.isDone(done)) ? "done" : "continue") satisfies FrameSignal;
  });

  const disconnected = (reason: string) =>
    Effect.sync(() => {
      spinner.stop();
      flushMarkdown();
      printError(session, `Lost the live connection to this thread. ${reason}`);
    }).pipe(Effect.andThen(finish("disconnected")));

  const turn = Effect.gen(function* () {
    yield* followThread(connection, threadId, handleFrame).pipe(
      Effect.matchCauseEffect({
        onSuccess: (finished) =>
          finished ? Effect.void : disconnected("The server closed the stream."),
        onFailure: (cause) =>
          Cause.hasInterruptsOnly(cause) ? Effect.void : disconnected(String(Cause.squash(cause))),
      }),
      Effect.ensuring(Deferred.succeed(ready, undefined)),
      Effect.forkScoped,
    );
    yield* Deferred.await(ready);
    if (send !== undefined && !(yield* Deferred.isDone(done))) {
      spinner.start("Thinking…");
      yield* sendMessage(connection, threadId, send);
    }
    return yield* Deferred.await(done);
  });

  const runPromise = Effect.runPromiseWith(yield* Effect.context<never>());
  let stopping = false;
  const interrupt = () => {
    spinner.stop();
    flushMarkdown();
    reader?.abortQuestion();
    // A second Ctrl+C stops watching if the agent has not stopped yet.
    if (stopping) return void runPromise(finish("detached"));
    stopping = true;
    output.write(`${ansi.yellow("⏹ Stopping agent…")}\n`);
    void runPromise(
      stopThread(connection, threadId).pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            stopping = false;
            printError(session, error.message);
          }),
        ),
      ),
    );
  };
  const restoreInterrupt = reader?.onInterrupt(interrupt);

  return yield* Effect.scoped(turn).pipe(
    // Without a prompt reader, Ctrl+C interrupts this fiber; stop the agent on the way out.
    Effect.onInterrupt(() =>
      reader === undefined ? stopThread(connection, threadId).pipe(Effect.ignore) : Effect.void,
    ),
    Effect.ensuring(
      Effect.sync(() => {
        restoreInterrupt?.();
        reader?.abortQuestion();
        spinner.stop();
        flushMarkdown();
      }),
    ),
  );
});
