// The plain scrollback REPL of `tempo code` (`--plain`, `--once`, and non-TTY use).

import { type ProjectId, type ThreadId } from "@drgloo/contracts/baseSchemas";
import { type ModelSelection } from "@drgloo/contracts/modelSelection";
import { type ServerProvider } from "@drgloo/contracts/server";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";

import * as ProcessRunner from "../processRunner.ts";
import type { CodeServerConnection } from "./codeClient.ts";
import {
  type AnsiPalette,
  type CodeSlashCommand,
  formatAgentsList,
  formatCodeHelp,
  formatProvidersList,
  parseCodeSlashCommand,
  sortProvidersForPicker,
} from "./codeFormatting.ts";
import { interactiveSelect, type PickerItem } from "./codePicker.ts";
import { TerminalSpinner, renderHeaderCard, renderMarkdownBlock } from "./codeRender.ts";
import {
  CodeCliError,
  createThread,
  delegateTask,
  describeUnfinishedAgents,
  enableProvider,
  fanOutTask,
  fetchAgents,
  fetchProviders,
  isTerminalRunStatus,
  listThreads,
  loadThread,
  matchAgentTarget,
  needsEnable,
  readGitDiffStat,
  readGitStatus,
  resolveResumeTarget,
  resolveWithAutoEnable,
  setRuntimeMode,
  stopThread,
  switchModel,
  threadStateFromProjection,
  waitForAgents,
  type CodeThreadState,
} from "./codeSession.ts";
import { sanitizeSingleLine, sanitizeTerminalText } from "./tui/screen.ts";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { createPromptReader, type PromptReader } from "./codeReplReader.ts";
import { printError, streamTurn, type ReplSession } from "./codeReplTurn.ts";

export interface ReplOptions {
  readonly connection: CodeServerConnection;
  readonly project: {
    readonly id: ProjectId;
    readonly title: string;
    readonly workspaceRoot: string;
  };
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly thread: CodeThreadState;
  readonly prompt?: string | undefined;
  readonly ansi: AnsiPalette;
  readonly output: NodeJS.WriteStream;
  readonly isInteractive: boolean;
}

const modelLabel = (selection: ModelSelection) => `${selection.instanceId}/${selection.model}`;

const withSpinner = <A, E, R>(
  session: ReplSession,
  label: string,
  effect: (update: (label: string) => void) => Effect.Effect<A, E, R>,
) =>
  Effect.suspend(() => {
    const spinner = new TerminalSpinner(session.isInteractive, session.ansi, session.output);
    spinner.start(label);
    return effect((next) => spinner.update(next)).pipe(
      Effect.ensuring(Effect.sync(() => spinner.stop())),
    );
  });

const announceEnabling = (session: ReplSession) => (label: string) => {
  session.output.write(
    `${session.ansi.dim(`Enabling ${sanitizeSingleLine(label)} and loading models…`)}\n`,
  );
};

const pickProviderAndModel = Effect.fn("cli.code.repl.pickProviderAndModel")(function* (
  session: ReplSession,
  reader: PromptReader,
) {
  const { ansi, output } = session;
  const current = session.thread.modelSelection;

  const providerItem = (provider: ServerProvider): PickerItem<ServerProvider> => {
    const enabled = provider.enabled && provider.status !== "disabled";
    const dot = !enabled
      ? ansi.dim("○")
      : provider.status === "ready"
        ? ansi.green("●")
        : provider.status === "warning"
          ? ansi.yellow("◐")
          : ansi.red("○");
    const count = provider.models.length;
    return {
      value: provider,
      label: `${dot} ${sanitizeSingleLine(provider.displayName ?? provider.instanceId)}`,
      badge: provider.instanceId === current.instanceId ? ansi.cyan("[active]") : undefined,
      detail: `(${provider.instanceId}) ${enabled ? `${provider.status}, ${count} ${count === 1 ? "model" : "models"}` : "disabled (Enter to enable)"}`,
      searchText: `${provider.instanceId} ${provider.driver} ${provider.displayName ?? ""}`,
    };
  };

  return yield* reader.withSuspended(
    Effect.gen(function* () {
      for (;;) {
        const sorted = sortProvidersForPicker(session.providers);
        const providerPick = yield* interactiveSelect({
          title: "Select provider",
          items: sorted.map(providerItem),
          initialIndex: Math.max(
            0,
            sorted.findIndex((provider) => provider.instanceId === current.instanceId),
          ),
          pageSize: 10,
          ansi,
          output,
        });
        if (providerPick.kind !== "selected") return undefined;

        let provider = providerPick.item.value;
        const name = sanitizeSingleLine(provider.displayName ?? provider.instanceId);
        if (needsEnable(provider)) {
          const target = provider;
          const enabled = yield* withSpinner(session, `Enabling ${name} and loading models…`, () =>
            enableProvider(session.connection, target),
          );
          session.providers = enabled.providers;
          provider = enabled.provider;
        }
        if (provider.models.length === 0) {
          const detail = provider.message ? ` ${sanitizeSingleLine(provider.message)}` : "";
          output.write(
            `${ansi.yellow(`⚠ ${name} has no models available yet (status: ${provider.status}).${detail}`)}\n`,
          );
          continue;
        }

        const isCurrent = (slug: string) =>
          provider.instanceId === current.instanceId && slug === current.model;
        const modelPick = yield* interactiveSelect({
          title: `Select model on ${name}`,
          items: provider.models.map((model) => ({
            value: model,
            label: model.slug,
            badge: isCurrent(model.slug) ? ansi.cyan("[active]") : undefined,
            detail: model.name !== model.slug ? model.name : undefined,
            searchText: `${model.slug} ${model.name}`,
          })),
          initialIndex: Math.max(
            0,
            provider.models.findIndex((model) => isCurrent(model.slug)),
          ),
          allowBack: true,
          pageSize: 12,
          ansi,
          output,
        });
        if (modelPick.kind === "back") continue;
        if (modelPick.kind !== "selected") return undefined;
        return {
          providerInstanceId: provider.instanceId,
          providerLabel: name,
          model: modelPick.item.value.slug,
        };
      }
    }),
  );
});

const applyModel = Effect.fn("cli.code.repl.applyModel")(function* (
  session: ReplSession,
  picked: {
    readonly providerInstanceId: ModelSelection["instanceId"];
    readonly providerLabel: string;
    readonly model: string;
  },
) {
  const next: ModelSelection = { instanceId: picked.providerInstanceId, model: picked.model };
  yield* switchModel(session.connection, session.thread.threadId, next);
  session.thread = { ...session.thread, modelSelection: next };
  session.output.write(
    `${session.ansi.green("✓")} Switched to ${session.ansi.bold(sanitizeSingleLine(`${picked.providerLabel} (${modelLabel(next)})`))}\n`,
  );
});

const runModelCommand = Effect.fn("cli.code.repl.model")(function* (
  session: ReplSession,
  reader: PromptReader,
  query: string | undefined,
) {
  session.providers = yield* fetchProviders(session.connection);
  if (query === undefined) {
    const picked = yield* pickProviderAndModel(session, reader);
    if (picked !== undefined) yield* applyModel(session, picked);
    return;
  }
  const result = yield* resolveWithAutoEnable({
    connection: session.connection,
    providers: session.providers,
    query,
    preferredProviderId: session.thread.modelSelection.instanceId,
    onEnabling: announceEnabling(session),
  });
  session.providers = result.providers;
  if ("error" in result.resolved) return printError(session, result.resolved.error);
  yield* applyModel(session, result.resolved);
});

const launchContext = (session: ReplSession, worktree: string | undefined) => ({
  connection: session.connection,
  projectId: session.project.id,
  runtimeMode: session.thread.runtimeMode,
  providers: session.providers,
  worktree,
  onEnabling: announceEnabling(session),
});

const runDelegate = Effect.fn("cli.code.repl.delegate")(function* (
  session: ReplSession,
  command: Extract<CodeSlashCommand, { type: "delegate" }>,
) {
  const { ansi, output } = session;
  session.providers = yield* fetchProviders(session.connection);
  const launched = yield* delegateTask({
    ...launchContext(session, command.worktree),
    target: command.target,
    task: command.task,
  });
  session.providers = launched.providers;
  session.delegatedIds.push(launched.threadId);
  const worktree = command.worktree
    ? ansi.dim(` [worktree from ${sanitizeSingleLine(command.worktree)}]`)
    : "";
  output.write(
    `${ansi.magenta("⚡")} Delegated to ${ansi.bold(`${launched.target.providerInstanceId}/${sanitizeSingleLine(launched.target.model)}`)} (thread ${ansi.cyan(launched.threadId.slice(0, 8))})${worktree}\n` +
      ansi.dim(
        "  Use /agents to check status, /wait to collect results, or /switch <index> to inspect.\n",
      ),
  );
});

const runFanOut = Effect.fn("cli.code.repl.fanOut")(function* (
  session: ReplSession,
  command: Extract<CodeSlashCommand, { type: "fanout" }>,
) {
  const { ansi, output } = session;
  session.providers = yield* fetchProviders(session.connection);
  const result = yield* fanOutTask({
    ...launchContext(session, command.worktree),
    targets: command.targets,
    task: command.task,
  });
  session.providers = result.providers;
  for (const launch of result.launches) {
    const label = sanitizeSingleLine(`${launch.target.providerInstanceId}/${launch.target.model}`);
    if (Result.isSuccess(launch.result)) {
      session.delegatedIds.push(launch.result.success);
      output.write(
        `  ${ansi.green("✓")} ${ansi.bold(label)} (${ansi.cyan(launch.result.success.slice(0, 8))})\n`,
      );
    } else {
      output.write(
        `  ${ansi.red("✗")} ${label}: ${sanitizeSingleLine(launch.result.failure.message)}\n`,
      );
    }
  }
  output.write(
    ansi.dim(
      "Run /wait to collect all replies, /agents to check status, or /switch <index> to focus one.\n",
    ),
  );
});

const listAgents = (session: ReplSession) =>
  fetchAgents(session.connection, session.rootThreadId, session.delegatedIds);

const runWait = Effect.fn("cli.code.repl.wait")(function* (
  session: ReplSession,
  reader: PromptReader,
) {
  const { ansi, output, rootThreadId } = session;
  const agents = yield* listAgents(session);
  if (agents.every((agent) => agent.threadId === rootThreadId)) {
    output.write(`${ansi.dim("No delegated agents in this session.")}\n`);
    return;
  }
  const cancelled = yield* Deferred.make<void>();
  const runPromise = Effect.runPromiseWith(yield* Effect.context<never>());
  const restore = reader.onInterrupt(() => void runPromise(Deferred.succeed(cancelled, undefined)));
  const results = yield* withSpinner(
    session,
    "Waiting for delegated agents… (Ctrl+C stops waiting)",
    (update) =>
      Effect.raceFirst(
        waitForAgents({
          connection: session.connection,
          rootThreadId,
          delegatedIds: session.delegatedIds,
          onProgress: (unfinished, total) => update(describeUnfinishedAgents(unfinished, total)),
        }).pipe(Effect.asSome),
        Deferred.await(cancelled).pipe(Effect.as(Option.none())),
      ),
  ).pipe(Effect.ensuring(Effect.sync(restore)));
  if (Option.isNone(results)) {
    output.write(`${ansi.yellow("Stopped waiting. The agents keep running.")}\n`);
    return;
  }
  output.write(`\n${ansi.bold("Delegated agent results:")}\n`);
  for (const { entry, reply } of results.value) {
    const badge =
      entry.status === "completed" || entry.status === "idle"
        ? ansi.green(entry.status)
        : ansi.red(entry.status);
    output.write(
      `\n${ansi.magenta("◆")} ${ansi.bold(sanitizeSingleLine(`${entry.provider}/${entry.model}`))} [${badge}] ${ansi.dim(`(${entry.threadId.slice(0, 8)})`)}\n`,
    );
    output.write(
      reply?.trim()
        ? renderMarkdownBlock(reply.trim(), ansi)
        : ansi.dim("  (no assistant message)\n"),
    );
  }
});

/** Shows a thread's recent messages and attaches to it while it is still running. */
const focusThread = Effect.fn("cli.code.repl.focusThread")(function* (
  session: ReplSession,
  threadId: ThreadId,
  options: { readonly asRoot: boolean; readonly history: number },
) {
  const { ansi, output } = session;
  const projection = yield* loadThread(session.connection, threadId);
  session.thread = threadStateFromProjection(projection, session.thread.branch);
  if (options.asRoot) {
    session.rootThreadId = session.thread.threadId;
    session.delegatedIds = [];
  }
  output.write(
    `${ansi.green("✓")} Switched to ${ansi.bold(sanitizeSingleLine(session.thread.title))} (${sanitizeSingleLine(modelLabel(session.thread.modelSelection))}, ${session.thread.threadId.slice(0, 8)})\n`,
  );
  for (const message of projection.messages.slice(-options.history)) {
    const header =
      message.role === "assistant" ? ansi.cyan("[assistant]") : ansi.dim(`[${message.role}]`);
    output.write(`\n${header}\n`);
    output.write(
      message.role === "assistant"
        ? renderMarkdownBlock(message.text.trim(), ansi)
        : `${sanitizeTerminalText(message.text.trim())}\n`,
    );
  }
  if (projection.runs.some((run) => !isTerminalRunStatus(run.status))) {
    output.write(ansi.dim("Attaching to running turn…\n"));
    yield* streamTurn(session);
  }
});

const runThreads = Effect.fn("cli.code.repl.threads")(function* (session: ReplSession) {
  const { ansi, output } = session;
  session.listedThreads = yield* listThreads(session.connection, {
    projectId: session.project.id,
    limit: 15,
  });
  output.write(
    `\n${ansi.bold(`Recent threads in ${sanitizeSingleLine(session.project.title)}:`)}\n`,
  );
  session.listedThreads.forEach((thread, index) => {
    const mark = thread.threadId === session.thread.threadId ? ansi.cyan("▸") : " ";
    output.write(
      `  ${mark} [${index + 1}] ${ansi.dim(thread.threadId.slice(0, 8))}  ${thread.status.padEnd(10)} ${ansi.dim(sanitizeSingleLine(`${thread.providerInstanceId}/${thread.model}`))}  ${sanitizeSingleLine(thread.title)}\n`,
    );
  });
  output.write(ansi.dim("\nResume with: /resume <number | threadId>\n"));
});

const runNew = Effect.fn("cli.code.repl.new")(function* (
  session: ReplSession,
  requestedTitle: string | undefined,
) {
  const title = requestedTitle ?? "New thread";
  const threadId = yield* createThread(session.connection, {
    projectId: session.project.id,
    title,
    modelSelection: session.thread.modelSelection,
    runtimeMode: session.thread.runtimeMode,
  });
  session.thread = { ...session.thread, threadId, title, worktreePath: null };
  session.rootThreadId = threadId;
  session.delegatedIds = [];
  session.output.write(
    `${session.ansi.green("✓")} Started new thread ${session.ansi.cyan(threadId.slice(0, 8))} (${sanitizeSingleLine(modelLabel(session.thread.modelSelection))})\n`,
  );
});

const runDiff = Effect.fn("cli.code.repl.diff")(function* (session: ReplSession) {
  const { ansi, output } = session;
  const cwd = session.thread.worktreePath ?? session.project.workspaceRoot;
  const files = yield* readGitStatus(cwd);
  if (files === undefined) return void output.write(`\n${ansi.dim("Not a git repository.")}\n`);
  if (files.length === 0) return void output.write(`\n${ansi.green("✓ Working tree clean.")}\n`);
  const lines = [ansi.bold("Workspace changes:")];
  for (const { code, path } of files.slice(0, 25)) {
    const color = code.includes("?") ? ansi.yellow : code.includes("D") ? ansi.red : ansi.green;
    lines.push(`  ${color(code)} ${sanitizeSingleLine(path)}`);
  }
  const stat = yield* readGitDiffStat(cwd);
  if (stat.length > 0) lines.push("", ansi.dim(sanitizeTerminalText(stat)));
  output.write(`\n${lines.join("\n")}\n`);
});

const printBanner = (session: ReplSession) => {
  const { thread, project, connection, output } = session;
  output.write(
    `${renderHeaderCard(
      {
        projectTitle: project.title,
        workspaceRoot: thread.worktreePath ?? project.workspaceRoot,
        provider: thread.modelSelection.instanceId,
        model: thread.modelSelection.model,
        runtimeMode: thread.runtimeMode,
        threadId: thread.threadId,
        serverOrigin: connection.origin,
        autoStarted: connection.autoStarted,
        branch: thread.branch,
        providerCount: session.providers.length,
        columns: output.columns ?? 84,
      },
      session.ansi,
    )}\n`,
  );
};

const printStatus = (session: ReplSession) => {
  const { ansi, thread, project, connection, output } = session;
  const lines = [
    `${ansi.bold("Server:")}   ${connection.origin}${connection.autoStarted ? " (auto-started)" : ""}`,
    `${ansi.bold("Project:")}  ${sanitizeSingleLine(`${project.title} (${project.workspaceRoot})`)}`,
    `${ansi.bold("Thread:")}   ${thread.threadId}`,
    `${ansi.bold("Model:")}    ${sanitizeSingleLine(modelLabel(thread.modelSelection))}`,
    `${ansi.bold("Mode:")}     ${thread.runtimeMode}`,
    ...(thread.branch ? [`${ansi.bold("Branch:")}   ${sanitizeSingleLine(thread.branch)}`] : []),
    ...(thread.worktreePath
      ? [`${ansi.bold("Worktree:")} ${sanitizeSingleLine(thread.worktreePath)}`]
      : []),
  ];
  output.write(`${lines.join("\n")}\n`);
};

const runSlashCommand = Effect.fn("cli.code.repl.command")(function* (
  session: ReplSession,
  reader: PromptReader,
  command: Exclude<CodeSlashCommand, { type: "exit" }>,
) {
  const { ansi, output, connection } = session;
  switch (command.type) {
    case "help":
      return void output.write(`\n${formatCodeHelp(ansi)}\n`);
    case "clear":
      output.write("\x1b[2J\x1b[H");
      return printBanner(session);
    case "diff":
      return yield* runDiff(session).pipe(Effect.provide(ProcessRunner.layer));
    case "providers": {
      session.providers = yield* fetchProviders(connection);
      const picked = yield* pickProviderAndModel(session, reader);
      if (picked !== undefined) return yield* applyModel(session, picked);
      return void output.write(
        `\n${formatProvidersList(session.providers, session.thread.modelSelection, ansi)}\n`,
      );
    }
    case "model":
      return yield* runModelCommand(session, reader, command.query);
    case "delegate":
      return yield* runDelegate(session, command);
    case "fanout":
      return yield* runFanOut(session, command);
    case "wait":
      return yield* runWait(session, reader);
    case "agents": {
      const agents = yield* listAgents(session);
      return void output.write(`\n${formatAgentsList(agents, session.thread.threadId, ansi)}\n`);
    }
    case "switch": {
      const found = matchAgentTarget(yield* listAgents(session), command.target);
      if ("error" in found) return printError(session, `${found.error} Run /agents to list them.`);
      return yield* focusThread(session, found.match.threadId, { asRoot: false, history: 1 });
    }
    case "threads":
      return yield* runThreads(session);
    case "resume": {
      const threadId = yield* resolveResumeTarget(
        connection,
        session.project.id,
        session.listedThreads,
        command.target,
      );
      return yield* focusThread(session, threadId, { asRoot: true, history: 3 });
    }
    case "new":
      return yield* runNew(session, command.title);
    case "mode":
      if (command.mode === undefined) {
        return void output.write(
          `Current permission mode: ${ansi.bold(session.thread.runtimeMode)}\n`,
        );
      }
      yield* setRuntimeMode(connection, session.thread.threadId, command.mode);
      session.thread = { ...session.thread, runtimeMode: command.mode };
      return void output.write(
        `${ansi.green("✓")} Permission mode set to ${ansi.bold(command.mode)}\n`,
      );
    case "stop":
      yield* stopThread(connection, session.thread.threadId);
      return void output.write(`${ansi.yellow("⏹ Stop requested.")}\n`);
    case "status":
      return printStatus(session);
    case "error":
      return printError(session, command.message);
    case "unknown":
      return printError(
        session,
        `Unknown command '/${command.name}'. Type /help for available commands.`,
      );
  }
});

const runPromptLoop = Effect.fn("cli.code.repl.loop")(function* (
  session: ReplSession,
  reader: PromptReader,
) {
  const { ansi, output } = session;
  for (;;) {
    const { threadId, modelSelection } = session.thread;
    const focus =
      threadId === session.rootThreadId ? "" : ` ${ansi.magenta(`[${threadId.slice(0, 8)}]`)}`;
    const line = yield* reader.readMultiline(
      `\n${ansi.cyan(sanitizeSingleLine(modelLabel(modelSelection)))}${focus} ${ansi.bold("›")} `,
      `${ansi.dim("  …")} `,
    );
    if (line === null) return void output.write("\n");
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const command = parseCodeSlashCommand(trimmed);
    if (command?.type === "exit") return;
    const action: Effect.Effect<
      unknown,
      { readonly message: string },
      ChildProcessSpawner.ChildProcessSpawner
    > =
      command === undefined
        ? streamTurn(session, trimmed)
        : runSlashCommand(session, reader, command);
    // A failed command or send leaves the session open.
    yield* action.pipe(
      Effect.catch((error) => Effect.sync(() => printError(session, error.message))),
    );
  }
});

export const runCodeRepl = Effect.fn("cli.code.repl.run")(function* (options: ReplOptions) {
  const session: ReplSession = {
    connection: options.connection,
    project: options.project,
    ansi: options.ansi,
    output: options.output,
    isInteractive: options.isInteractive,
    providers: options.providers,
    thread: options.thread,
    rootThreadId: options.thread.threadId,
    delegatedIds: [],
    listedThreads: [],
    reader: options.isInteractive
      ? createPromptReader(process.stdin, options.output, () => session.providers)
      : undefined,
  };
  const { reader } = session;
  if (reader !== undefined) printBanner(session);

  yield* Effect.gen(function* () {
    if (options.prompt !== undefined) {
      const send = streamTurn(session, options.prompt);
      if (reader === undefined) {
        const outcome = yield* send;
        if (outcome !== "completed") {
          const stopped = session.connection.autoStarted
            ? " The auto-started server stops with this command."
            : "";
          return yield* new CodeCliError({
            detail: `The run did not complete (${outcome}).${stopped}`,
          });
        }
        return;
      }
      yield* send.pipe(
        Effect.catch((error) => Effect.sync(() => printError(session, error.message))),
      );
    }
    if (reader !== undefined) yield* runPromptLoop(session, reader);
  }).pipe(Effect.ensuring(Effect.sync(() => reader?.close())));
});
