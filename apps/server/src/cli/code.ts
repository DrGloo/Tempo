// @effect-diagnostics nodeBuiltinImport:off
import * as NodeCrypto from "node:crypto";
import * as NodePath from "node:path";
import * as NodeReadlinePromises from "node:readline/promises";

import {
  CommandId,
  GitRefName,
  MessageId,
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2ThreadProjection,
  ProjectId,
  RuntimeMode,
  ThreadId,
  TrimmedNonEmptyString,
  WS_METHODS,
  type ModelSelection,
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2ThreadLaunchWorkspaceStrategy,
  type OrchestrationV2TurnItem,
  type ProviderApprovalDecision,
  type ServerProvider,
} from "@drgloo/contracts";
import * as HostProcess from "@drgloo/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Runtime from "effect/Runtime";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Argument, Command, Flag } from "effect/cli";

import { expandHomePath } from "../os-jank.ts";
import * as ProcessRunner from "../processRunner.ts";
import { baseDirFlag } from "./config.ts";
import {
  CodeServerConnectionError,
  CodeServerStartupError,
  type CodeServerConnection,
  withCodeServerConnection,
} from "./codeClient.ts";
import {
  type AgentListEntry,
  type AnsiPalette,
  completeCodeInput,
  formatAgentsList,
  formatCodeHelp,
  formatProvidersList,
  formatSubagentUpdate,
  formatTurnItemActivity,
  makeAnsiPalette,
  parseCodeSlashCommand,
  pickDefaultModelSelection,
  resolveProviderModelSelection,
  sortProvidersForPicker,
} from "./codeFormatting.ts";
import { interactiveSelect, type PickerItem } from "./codePicker.ts";
import {
  StreamingMarkdownRenderer,
  TerminalSpinner,
  formatTurnFooter,
  renderHeaderCard,
  renderMarkdownBlock,
} from "./codeRender.ts";
import { runCodeTui } from "./tui/app.ts";
import { TUI_THEME_IDS, type TuiThemeId } from "./tui/themes.ts";

const TERMINAL_RUN_STATUSES = new Set([
  "completed",
  "failed",
  "cancelled",
  "interrupted",
  "rolled_back",
]);

const ToolResult = Schema.Struct({
  isError: Schema.optional(Schema.Boolean),
  structuredContent: Schema.optional(Schema.Unknown),
  content: Schema.optional(
    Schema.Array(Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) })),
  ),
});

const decodeToolResult = Schema.decodeUnknownEffect(ToolResult);
const decodeRuntimeMode = Schema.decodeUnknownEffect(RuntimeMode);

const ProjectListResult = Schema.Struct({
  projects: Schema.Array(
    Schema.Struct({ id: ProjectId, title: Schema.String, workspaceRoot: Schema.String }),
  ),
  nextCursor: Schema.NullOr(Schema.Int),
});

const ProjectCreateResult = Schema.Struct({
  id: ProjectId,
  title: Schema.String,
  workspaceRoot: Schema.String,
});

const ThreadListResult = Schema.Struct({
  threads: Schema.Array(
    Schema.Struct({
      threadId: ThreadId,
      title: Schema.String,
      status: Schema.String,
      providerInstanceId: Schema.String,
      model: Schema.String,
      branch: Schema.NullOr(Schema.String),
    }),
  ),
  nextCursor: Schema.NullOr(Schema.Int),
});

export class CodeCliError extends Schema.TaggedError<CodeCliError>()("CodeCliError", {
  detail: Schema.String,
}) {
  override readonly [Runtime.errorReported] = false;
  override get message(): string {
    return this.detail;
  }
}

const isExpectedCodeError = Schema.is(
  Schema.Union([CodeCliError, CodeServerStartupError, CodeServerConnectionError]),
);

const reportCodeErrors = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.tapError((error) =>
      isExpectedCodeError(error) ? Console.error(error.message) : Effect.void,
    ),
  );

const newCommandId = () => CommandId.make(NodeCrypto.randomUUID());
const newMessageId = () => MessageId.make(NodeCrypto.randomUUID());
const newThreadId = () => ThreadId.make(NodeCrypto.randomUUID());

const callMcpTool = Effect.fn("cli.code.callMcpTool")(function* <S extends Schema.Decoder<unknown>>(
  connection: CodeServerConnection,
  tool: string,
  args: Readonly<Record<string, unknown>>,
  schema: S,
) {
  const raw = yield* connection.mcp
    .call(tool, args)
    .pipe(
      Effect.mapError((cause) => new CodeCliError({ detail: `${tool} failed: ${cause.message}` })),
    );
  const decoded = yield* decodeToolResult(raw).pipe(
    Effect.mapError(() => new CodeCliError({ detail: `Unexpected response from ${tool}.` })),
  );
  if (decoded.isError === true) {
    const text =
      decoded.content?.find((part) => part.text !== undefined)?.text ?? `${tool} failed.`;
    return yield* new CodeCliError({ detail: text });
  }
  return yield* Schema.decodeUnknownEffect(schema)(decoded.structuredContent).pipe(
    Effect.mapError(() => new CodeCliError({ detail: `Could not decode ${tool} response.` })),
  );
});

const resolveOrCreateProject = Effect.fn("cli.code.resolveOrCreateProject")(function* (
  connection: CodeServerConnection,
  targetPath: string,
) {
  const projects: Array<{ id: ProjectId; title: string; workspaceRoot: string }> = [];
  let cursor: number | null = 0;
  while (cursor !== null) {
    const page: typeof ProjectListResult.Type = yield* callMcpTool(
      connection,
      "tempo_project_list",
      { cursor, limit: 100 },
      ProjectListResult,
    );
    projects.push(...page.projects);
    cursor = page.nextCursor;
  }

  const byId = projects.find((project) => project.id === targetPath);
  if (byId !== undefined) return byId;

  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  const cwd = yield* HostProcess.WorkingDirectory;
  const expanded = yield* expandHomePath(targetPath);
  const resolved = path.resolve(cwd, expanded);
  const canonical = yield* fs.realPath(resolved).pipe(Effect.orElseSucceed(() => resolved));

  const contains = (root: string, candidate: string) => {
    const rel = path.relative(root, candidate);
    return (
      rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
    );
  };

  let bestMatch:
    | { id: ProjectId; title: string; workspaceRoot: string; rootLen: number }
    | undefined;
  for (const project of projects) {
    const projectReal = yield* fs
      .realPath(project.workspaceRoot)
      .pipe(Effect.orElseSucceed(() => project.workspaceRoot));
    if (contains(projectReal, canonical)) {
      if (bestMatch === undefined || projectReal.length > bestMatch.rootLen) {
        bestMatch = { ...project, rootLen: projectReal.length };
      }
    }
  }
  if (bestMatch !== undefined) {
    return {
      id: bestMatch.id,
      title: bestMatch.title,
      workspaceRoot: bestMatch.workspaceRoot,
    };
  }

  const dirExists = yield* fs.exists(canonical);
  if (!dirExists) {
    return yield* new CodeCliError({
      detail: `Directory does not exist: ${canonical}`,
    });
  }
  const title = NodePath.basename(canonical) || "workspace";
  return yield* callMcpTool(
    connection,
    "tempo_project_create",
    { title, workspaceRoot: canonical },
    ProjectCreateResult,
  );
});

const fetchProviders = Effect.fn("cli.code.fetchProviders")(function* (
  connection: CodeServerConnection,
) {
  const config = yield* connection.rpc[WS_METHODS.serverGetConfig]({}).pipe(
    Effect.mapError(
      (cause) => new CodeCliError({ detail: `Failed to load server config: ${String(cause)}` }),
    ),
  );
  return config.providers;
});

const enableAndRefreshProvider = Effect.fn("cli.code.enableAndRefreshProvider")(
  function* (options: {
    readonly connection: CodeServerConnection;
    readonly provider: ServerProvider;
    readonly ansi: AnsiPalette;
    readonly output: NodeJS.WritableStream;
    readonly isInteractive: boolean;
  }) {
    const { connection, provider, ansi, output, isInteractive } = options;
    const label = provider.displayName ?? provider.instanceId;
    const spinner = new TerminalSpinner(isInteractive, ansi, output);
    spinner.start(`Enabling ${label} and loading models…`);
    try {
      if (!provider.enabled || provider.status === "disabled") {
        const settings = yield* connection.rpc[WS_METHODS.serverGetSettings]({}).pipe(
          Effect.option,
        );
        const existingInstances = Option.isSome(settings) ? settings.value.providerInstances : {};
        const currentEntry = existingInstances[provider.instanceId];
        const existingConfig =
          currentEntry?.config !== null &&
          typeof currentEntry?.config === "object" &&
          !Array.isArray(currentEntry?.config)
            ? (currentEntry.config as Record<string, unknown>)
            : {};
        yield* connection.rpc[WS_METHODS.serverUpdateSettings]({
          patch: {
            providerInstances: {
              ...existingInstances,
              [provider.instanceId]: {
                ...(currentEntry ?? { driver: provider.driver }),
                enabled: true,
                config: { ...existingConfig, enabled: true },
              },
            },
          },
        }).pipe(Effect.ignore);
      }

      yield* connection.rpc[WS_METHODS.serverRefreshProviders]({
        instanceId: provider.instanceId,
        fresh: true,
        refreshModels: true,
      }).pipe(Effect.ignore);

      const updatedProviders = yield* fetchProviders(connection);
      const updated =
        updatedProviders.find((p) => p.instanceId === provider.instanceId) ?? provider;
      return { providers: updatedProviders, provider: updated };
    } finally {
      spinner.stop();
    }
  },
);

const resolveWithAutoEnable = Effect.fn("cli.code.resolveWithAutoEnable")(function* (options: {
  readonly connection: CodeServerConnection;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly query: string;
  readonly preferredProviderId?: string | undefined;
  readonly ansi: AnsiPalette;
  readonly output: NodeJS.WritableStream;
  readonly isInteractive: boolean;
}) {
  const { connection, query, preferredProviderId, ansi, output, isInteractive } = options;
  let providers = options.providers;

  const direct = resolveProviderModelSelection(providers, query, { preferredProviderId });
  if (!("error" in direct)) {
    return { providers, resolved: direct };
  }

  const providerToken = (query.includes("/") ? query.slice(0, query.indexOf("/")) : query)
    .trim()
    .toLowerCase();
  const disabledMatch = providers.find(
    (p) =>
      (!p.enabled || p.status === "disabled" || p.models.length === 0) &&
      (p.instanceId.toLowerCase() === providerToken ||
        p.driver.toLowerCase() === providerToken ||
        (p.displayName ?? p.instanceId).toLowerCase() === providerToken ||
        p.instanceId.toLowerCase().startsWith(providerToken)),
  );
  if (disabledMatch === undefined) {
    return { providers, resolved: direct };
  }

  const refreshed = yield* enableAndRefreshProvider({
    connection,
    provider: disabledMatch,
    ansi,
    output,
    isInteractive,
  });
  providers = refreshed.providers;
  const retried = resolveProviderModelSelection(providers, query, { preferredProviderId });
  return { providers, resolved: retried };
});

const detectGitBranch = Effect.fn("cli.code.detectGitBranch")(function* (cwd: string) {
  const runner = yield* ProcessRunner.ProcessRunner;
  const res = yield* runner
    .run({ command: "git", args: ["rev-parse", "--abbrev-ref", "HEAD"], cwd })
    .pipe(Effect.option);
  if (Option.isSome(res) && res.value.code === 0) {
    const branch = res.value.stdout.trim();
    return branch.length > 0 && branch !== "HEAD" ? branch : null;
  }
  return null;
});

const readGitDiffSummary = Effect.fn("cli.code.readGitDiffSummary")(function* (
  cwd: string,
  ansi: AnsiPalette,
) {
  const runner = yield* ProcessRunner.ProcessRunner;
  const statusRes = yield* runner
    .run({ command: "git", args: ["status", "--short"], cwd })
    .pipe(Effect.option);
  const diffRes = yield* runner
    .run({ command: "git", args: ["diff", "--stat"], cwd })
    .pipe(Effect.option);

  if (Option.isNone(statusRes) || statusRes.value.code !== 0) {
    return ansi.dim("Not a git repository.");
  }

  const statusText = statusRes.value.stdout.trim();
  const diffText =
    Option.isSome(diffRes) && diffRes.value.code === 0 ? diffRes.value.stdout.trim() : "";

  if (statusText.length === 0 && diffText.length === 0) {
    return ansi.green("✓ Working tree clean.");
  }

  const lines: Array<string> = [ansi.bold("Workspace changes:")];
  if (statusText.length > 0) {
    for (const line of statusText.split("\n").slice(0, 25)) {
      const code = line.slice(0, 2);
      const file = line.slice(3);
      const coloredCode = code.includes("?")
        ? ansi.yellow(code)
        : code.includes("D")
          ? ansi.red(code)
          : ansi.green(code);
      lines.push(`  ${coloredCode} ${file}`);
    }
  }
  if (diffText.length > 0) {
    lines.push("", ansi.dim(diffText));
  }
  return lines.join("\n");
});

function createPromptReader(
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
  getProviders: () => ReadonlyArray<ServerProvider>,
) {
  let history: Array<string> = [];
  let closed = false;
  const makeRl = () => {
    const instance = NodeReadlinePromises.createInterface({
      input,
      output,
      history,
      completer: (line: string): [Array<string>, string] => {
        const [hits, target] = completeCodeInput(line, getProviders());
        return [[...hits], target];
      },
    });
    instance.once("close", () => {
      const maybeHistory = (instance as unknown as { history?: Array<string> }).history;
      if (Array.isArray(maybeHistory)) {
        history = [...maybeHistory];
      }
    });
    return instance;
  };
  let rl = makeRl();

  return {
    question: (promptText: string) =>
      Effect.promise(async () => {
        if (closed) return null;
        try {
          return await rl.question(promptText);
        } catch {
          return null;
        }
      }),
    readMultiline: (promptText: string, continuationPrompt: string) =>
      Effect.promise(async () => {
        if (closed) return null;
        try {
          const first = await rl.question(promptText);
          if (!first.endsWith("\\")) return first;
          const lines: Array<string> = [first.slice(0, -1)];
          for (;;) {
            const next = await rl.question(continuationPrompt);
            if (next.endsWith("\\")) {
              lines.push(next.slice(0, -1));
            } else {
              lines.push(next);
              break;
            }
          }
          return lines.join("\n");
        } catch {
          return null;
        }
      }),
    withSuspended: <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          rl.close();
        }),
        () => effect,
        () =>
          Effect.sync(() => {
            if (!closed) {
              rl = makeRl();
            }
          }),
      ),
    close: () => {
      if (!closed) {
        closed = true;
        rl.close();
      }
    },
  };
}

const pickProviderAndModelInteractive = Effect.fn("cli.code.pickProviderAndModelInteractive")(
  function* (options: {
    readonly connection: CodeServerConnection;
    readonly providers: ReadonlyArray<ServerProvider>;
    readonly currentModelSelection: ModelSelection;
    readonly promptReader: ReturnType<typeof createPromptReader>;
    readonly ansi: AnsiPalette;
    readonly output: NodeJS.WriteStream;
    readonly isInteractive: boolean;
  }) {
    const { connection, currentModelSelection, promptReader, ansi, output, isInteractive } =
      options;
    let providers = options.providers;

    return yield* promptReader.withSuspended(
      Effect.gen(function* () {
        for (;;) {
          const sorted = sortProvidersForPicker(providers);
          const providerItems: Array<PickerItem<ServerProvider>> = sorted.map((p) => {
            const isEnabled = p.enabled && p.status !== "disabled";
            const dot = !isEnabled
              ? ansi.dim("○")
              : p.status === "ready"
                ? ansi.green("●")
                : p.status === "warning"
                  ? ansi.yellow("◐")
                  : ansi.red("○");
            const activeTag =
              p.instanceId === currentModelSelection.instanceId ? ansi.cyan("[active]") : undefined;
            const statusText = isEnabled
              ? `${p.status}, ${p.models.length} ${p.models.length === 1 ? "model" : "models"}`
              : "disabled (Enter to enable)";
            return {
              value: p,
              label: `${dot} ${p.displayName ?? p.instanceId}`,
              badge: activeTag,
              detail: `(${p.instanceId}) ${statusText}`,
              searchText: `${p.instanceId} ${p.driver} ${p.displayName ?? ""}`,
            };
          });

          const initialProviderIdx = Math.max(
            0,
            sorted.findIndex((p) => p.instanceId === currentModelSelection.instanceId),
          );

          const providerPick = yield* interactiveSelect({
            title: "Select provider",
            items: providerItems,
            initialIndex: initialProviderIdx,
            pageSize: 10,
            ansi,
            output,
          });

          if (providerPick.kind !== "selected") {
            return { providers, selection: undefined };
          }

          let chosenProvider = providerPick.item.value;
          if (
            !chosenProvider.enabled ||
            chosenProvider.status === "disabled" ||
            chosenProvider.models.length === 0
          ) {
            const refreshed = yield* enableAndRefreshProvider({
              connection,
              provider: chosenProvider,
              ansi,
              output,
              isInteractive,
            });
            providers = refreshed.providers;
            chosenProvider = refreshed.provider;
          }

          if (chosenProvider.models.length === 0) {
            const detail = chosenProvider.message ? ` ${chosenProvider.message}` : "";
            output.write(
              `${ansi.yellow(`⚠ ${chosenProvider.displayName ?? chosenProvider.instanceId} has no models available yet (status: ${chosenProvider.status}).${detail}`)}\n`,
            );
            continue;
          }

          const modelItems: Array<PickerItem<ServerProvider["models"][number]>> =
            chosenProvider.models.map((m) => {
              const isCurrent =
                chosenProvider.instanceId === currentModelSelection.instanceId &&
                m.slug === currentModelSelection.model;
              return {
                value: m,
                label: m.slug,
                badge: isCurrent ? ansi.cyan("[active]") : undefined,
                detail: m.name !== m.slug ? m.name : undefined,
                searchText: `${m.slug} ${m.name}`,
              };
            });

          const initialModelIdx = Math.max(
            0,
            chosenProvider.models.findIndex(
              (m) =>
                chosenProvider.instanceId === currentModelSelection.instanceId &&
                m.slug === currentModelSelection.model,
            ),
          );

          const modelPick = yield* interactiveSelect({
            title: `Select model on ${chosenProvider.displayName ?? chosenProvider.instanceId}`,
            items: modelItems,
            initialIndex: initialModelIdx,
            allowBack: true,
            pageSize: 12,
            ansi,
            output,
          });

          if (modelPick.kind === "back") {
            continue;
          }
          if (modelPick.kind !== "selected") {
            return { providers, selection: undefined };
          }

          return {
            providers,
            selection: {
              providerInstanceId: chosenProvider.instanceId,
              providerLabel: chosenProvider.displayName ?? chosenProvider.instanceId,
              model: modelPick.item.value.slug,
              modelName: modelPick.item.value.name,
            },
          };
        }
      }),
    );
  },
);

const promptApprovalDecision = Effect.fn("cli.code.promptApprovalDecision")(function* (
  promptReader: ReturnType<typeof createPromptReader>,
  request: OrchestrationV2RuntimeRequest,
  turnItem: Extract<OrchestrationV2TurnItem, { type: "approval_request" }> | undefined,
  ansi: AnsiPalette,
  output: NodeJS.WritableStream,
) {
  const label = turnItem?.prompt ?? turnItem?.reason ?? request.kind;
  output.write(
    `\n${ansi.yellow("⚠ Approval required")} ${ansi.dim(`(${request.kind})`)}: ${label}\n`,
  );
  for (;;) {
    const raw = yield* promptReader.question(
      `${ansi.yellow("[a]")} Accept  ${ansi.cyan("[s]")} Session  ${ansi.red("[d]")} Decline  ${ansi.dim("[c]")} Cancel > `,
    );
    if (raw === null) return "cancel" as ProviderApprovalDecision;
    const choice = raw.trim().toLowerCase();
    if (choice === "a" || choice === "y" || choice === "accept" || choice === "yes") {
      return "accept" as ProviderApprovalDecision;
    }
    if (choice === "s" || choice === "session") {
      return "acceptForSession" as ProviderApprovalDecision;
    }
    if (choice === "d" || choice === "n" || choice === "decline" || choice === "no") {
      return "decline" as ProviderApprovalDecision;
    }
    if (choice === "c" || choice === "cancel") {
      return "cancel" as ProviderApprovalDecision;
    }
  }
});

const promptUserInputAnswers = Effect.fn("cli.code.promptUserInputAnswers")(function* (
  promptReader: ReturnType<typeof createPromptReader>,
  turnItem: Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>,
  ansi: AnsiPalette,
  output: NodeJS.WritableStream,
) {
  const answers: Record<string, unknown> = {};
  output.write(`\n${ansi.cyan("? Agent question:")}\n`);
  for (const q of turnItem.questions) {
    output.write(`  ${ansi.bold(q.question)}\n`);
    if (q.options && q.options.length > 0) {
      q.options.forEach((opt, idx) => {
        const desc = opt.description ? ansi.dim(` - ${opt.description}`) : "";
        output.write(`    [${idx + 1}] ${opt.label}${desc}\n`);
      });
    }
    const raw = yield* promptReader.question(`  ${ansi.cyan(">")} `);
    const trimmed = (raw ?? "").trim();
    if (q.options && q.options.length > 0) {
      const idx = Number.parseInt(trimmed, 10);
      const picked =
        Number.isFinite(idx) && idx >= 1 && idx <= q.options.length
          ? q.options[idx - 1]?.label
          : undefined;
      answers[q.id] = picked ?? trimmed;
    } else {
      answers[q.id] = trimmed;
    }
  }
  return answers;
});

const streamActiveTurn = Effect.fn("cli.code.streamActiveTurn")(function* (options: {
  readonly connection: CodeServerConnection;
  readonly threadId: ThreadId;
  readonly modelSelection: ModelSelection;
  readonly promptReader: ReturnType<typeof createPromptReader> | undefined;
  readonly ansi: AnsiPalette;
  readonly output: NodeJS.WritableStream;
  readonly isInteractive: boolean;
  readonly sendInitial?: { readonly text: string } | undefined;
  readonly activeDelegatedCount?: () => number;
}) {
  const {
    connection,
    threadId,
    modelSelection,
    promptReader,
    ansi,
    output,
    isInteractive,
    sendInitial,
  } = options;

  const startedAt = yield* Clock.currentTimeMillis;
  const spinner = new TerminalSpinner(isInteractive, ansi, output);
  const done = yield* Deferred.make<void>();
  const printedMessageOffsets = new Map<string, number>();
  const printedActivityKeys = new Set<string>();
  const handledRequestIds = new Set<string>();
  const turnItemsByRequestId = new Map<string, OrchestrationV2TurnItem>();
  const knownPriorRunIds = new Set<string>();
  const toolItemIds = new Set<string>();
  const fileEditItemIds = new Set<string>();
  let trackedRunId: string | undefined;
  let sawSnapshot = false;
  let printedAssistantReply = false;

  const writeClean = (chunk: string) => {
    spinner.clear();
    output.write(chunk);
  };

  let mdRenderer = new StreamingMarkdownRenderer(ansi, writeClean);

  const flushMarkdown = () => {
    if (mdRenderer.wroteAnything) {
      mdRenderer.finish();
      mdRenderer = new StreamingMarkdownRenderer(ansi, writeClean);
    }
  };

  const handlePendingRequest = Effect.fn("cli.code.handlePendingRequest")(function* (
    req: OrchestrationV2RuntimeRequest,
  ) {
    if (req.status !== "pending" || handledRequestIds.has(req.id)) return;
    handledRequestIds.add(req.id);
    spinner.stop();
    flushMarkdown();

    if (promptReader === undefined) {
      output.write(
        `${ansi.yellow("⚠ Pending request requires interactive terminal")} (${req.kind}). Open this thread in Tempo to respond.\n`,
      );
      return;
    }

    const item = turnItemsByRequestId.get(req.id);
    if (req.kind === "user_input" && item?.type === "user_input_request") {
      const answers = yield* promptUserInputAnswers(promptReader, item, ansi, output);
      yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
        type: "runtime-request.respond",
        commandId: newCommandId(),
        threadId,
        requestId: req.id,
        answers,
      }).pipe(Effect.ignore);
    } else {
      const approvalItem = item?.type === "approval_request" ? item : undefined;
      const decision = yield* promptApprovalDecision(promptReader, req, approvalItem, ansi, output);
      yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
        type: "runtime-request.respond",
        commandId: newCommandId(),
        threadId,
        requestId: req.id,
        decision,
      }).pipe(Effect.ignore);
    }
    spinner.start("Continuing…");
  });

  const indexTurnItem = (item: OrchestrationV2TurnItem) => {
    if (item.type === "approval_request" || item.type === "user_input_request") {
      turnItemsByRequestId.set(item.requestId, item);
    }
  };

  const maybePrintTurnItem = (item: OrchestrationV2TurnItem) => {
    indexTurnItem(item);
    if (item.type === "assistant_message" || item.type === "user_message") return;
    if (item.type === "reasoning") {
      spinner.update("Thinking…");
      return;
    }
    if (item.type === "proposed_plan" && !item.streaming && item.markdown.trim().length > 0) {
      const planKey = `plan:${item.id}`;
      if (!printedActivityKeys.has(planKey)) {
        printedActivityKeys.add(planKey);
        flushMarkdown();
        writeClean(`\n${ansi.bold(ansi.cyan("Proposed Plan"))}\n`);
        writeClean(renderMarkdownBlock(item.markdown, ansi));
      }
      return;
    }
    if (item.type === "file_change") {
      fileEditItemIds.add(item.id);
      toolItemIds.add(item.id);
      spinner.update(`Editing ${item.fileName}…`);
    } else if (item.type === "command_execution") {
      toolItemIds.add(item.id);
      spinner.update("Running command…");
    } else if (
      item.type === "dynamic_tool" ||
      item.type === "file_search" ||
      item.type === "web_search"
    ) {
      toolItemIds.add(item.id);
      spinner.update(
        `Running ${item.type === "dynamic_tool" ? (item.toolName ?? "tool") : item.type}…`,
      );
    } else if (item.type === "subagent") {
      spinner.update(`Delegating to ${item.providerInstanceId}…`);
    }

    const key = `${item.id}:${item.status}`;
    if (printedActivityKeys.has(key)) return;
    printedActivityKeys.add(key);
    const line = formatTurnItemActivity(item, ansi);
    if (line !== undefined) {
      flushMarkdown();
      writeClean(`${line}\n`);
    }
  };

  const stream = connection.rpc[ORCHESTRATION_V2_WS_METHODS.subscribeThread]({ threadId });
  const dispatchReady = yield* Deferred.make<void>();

  const consumerFiber = yield* stream.pipe(
    Stream.runForEach((frame) =>
      Effect.gen(function* () {
        if (frame.kind === "snapshot") {
          const proj = frame.projection;
          for (const msg of proj.messages) {
            printedMessageOffsets.set(msg.id, msg.text.length);
          }
          for (const item of proj.turnItems) {
            indexTurnItem(item);
            printedActivityKeys.add(`${item.id}:${item.status}`);
          }
          if (sendInitial !== undefined) {
            for (const run of proj.runs) {
              knownPriorRunIds.add(run.id);
            }
          } else {
            const activeRun = proj.runs.find((r) => !TERMINAL_RUN_STATUSES.has(r.status));
            if (activeRun !== undefined) {
              trackedRunId = activeRun.id;
              spinner.start("Running…");
            } else {
              yield* Deferred.succeed(done, undefined);
            }
          }
          for (const req of proj.runtimeRequests) {
            if (req.status === "pending") {
              yield* handlePendingRequest(req);
            }
          }
          if (!sawSnapshot) {
            sawSnapshot = true;
            yield* Deferred.succeed(dispatchReady, undefined);
          }
          return;
        }

        if (frame.kind === "text-delta") {
          if (frame.target === "message") {
            const prev = printedMessageOffsets.get(frame.id) ?? 0;
            if (frame.offset >= prev) {
              spinner.clear();
              mdRenderer.push(frame.chunk);
              if (frame.chunk.length > 0) {
                printedAssistantReply = true;
              }
              printedMessageOffsets.set(frame.id, frame.offset + frame.chunk.length);
            }
            if (frame.done) {
              flushMarkdown();
            }
          }
          return;
        }

        if (frame.kind === "event") {
          const event = frame.event;
          switch (event.type) {
            case "run.created": {
              const run = event.payload;
              if (!knownPriorRunIds.has(run.id)) {
                trackedRunId = run.id;
                spinner.start("Thinking…");
              }
              break;
            }
            case "run.updated": {
              const run = event.payload;
              if (trackedRunId === undefined && !knownPriorRunIds.has(run.id)) {
                trackedRunId = run.id;
              }
              if (run.id === trackedRunId && TERMINAL_RUN_STATUSES.has(run.status)) {
                spinner.stop();
                flushMarkdown();
                if (run.status === "completed" && !printedAssistantReply) {
                  const latestProj = yield* connection.rpc[
                    ORCHESTRATION_V2_WS_METHODS.getThreadProjection
                  ]({ threadId }).pipe(Effect.option);
                  if (Option.isSome(latestProj)) {
                    const msg = latestProj.value.messages
                      .filter((m) => m.role === "assistant" && m.runId === run.id)
                      .slice(-1)[0];
                    if (msg && msg.text.trim().length > 0) {
                      printedAssistantReply = true;
                      output.write(renderMarkdownBlock(msg.text.trim(), ansi));
                    }
                  }
                }
                if (run.status === "failed") {
                  output.write(`${ansi.red("✗ Run failed.")}\n`);
                } else if (run.status === "interrupted" || run.status === "cancelled") {
                  output.write(`${ansi.yellow(`⏹ Run ${run.status}.`)}\n`);
                } else if (isInteractive) {
                  const elapsed = (yield* Clock.currentTimeMillis) - startedAt;
                  const footer = formatTurnFooter(
                    {
                      provider: modelSelection.instanceId,
                      model: modelSelection.model,
                      durationMs: elapsed,
                      toolCount: toolItemIds.size,
                      fileEditCount: fileEditItemIds.size,
                      activeDelegatedCount: options.activeDelegatedCount?.() ?? 0,
                    },
                    ansi,
                  );
                  output.write(`\n${footer}\n`);
                }
                yield* Deferred.succeed(done, undefined);
              }
              break;
            }
            case "message.updated": {
              const msg = event.payload;
              if (msg.role === "assistant") {
                const prev = printedMessageOffsets.get(msg.id) ?? 0;
                if (msg.text.length > prev) {
                  const remainder = msg.text.slice(prev);
                  spinner.clear();
                  mdRenderer.push(remainder);
                  printedAssistantReply = true;
                  printedMessageOffsets.set(msg.id, msg.text.length);
                }
                if (!msg.streaming) {
                  flushMarkdown();
                }
              }
              break;
            }
            case "turn-item.updated": {
              maybePrintTurnItem(event.payload);
              break;
            }
            case "subagent.updated": {
              const sub = event.payload;
              const key = `sub:${sub.id}:${sub.status}`;
              if (!printedActivityKeys.has(key)) {
                printedActivityKeys.add(key);
                flushMarkdown();
                writeClean(`${formatSubagentUpdate(sub, ansi)}\n`);
              }
              break;
            }
            case "runtime-request.updated": {
              yield* handlePendingRequest(event.payload);
              break;
            }
            default:
              break;
          }
        }
      }),
    ),
    Effect.catchCause(() => Deferred.succeed(done, undefined)),
    Effect.forkScoped,
  );

  yield* Deferred.await(dispatchReady);

  if (sendInitial !== undefined) {
    spinner.start("Thinking…");
    yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
      type: "message.dispatch",
      createdBy: "user",
      creationSource: "server",
      commandId: newCommandId(),
      threadId,
      messageId: newMessageId(),
      text: sendInitial.text,
      attachments: [],
      dispatchMode: { type: "start_immediately" },
    }).pipe(
      Effect.mapError(
        (cause) => new CodeCliError({ detail: `Failed to send message: ${String(cause)}` }),
      ),
    );
  }

  // Handle Ctrl+C during an active run by interrupting the agent instead of killing the CLI.
  const runStop = Effect.runPromiseWith(yield* Effect.context<never>());
  const onSigInt = () => {
    spinner.stop();
    flushMarkdown();
    output.write(`${ansi.yellow("⏹ Stopping agent…")}\n`);
    void runStop(
      connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
        type: "thread.stop",
        commandId: newCommandId(),
        threadId,
        stopDelegatedTasks: true,
      }).pipe(Effect.ignore),
    );
  };
  process.on("SIGINT", onSigInt);

  yield* Deferred.await(done).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        process.off("SIGINT", onSigInt);
        spinner.stop();
        flushMarkdown();
      }),
    ),
    Effect.ensuring(Fiber.interrupt(consumerFiber)),
  );
});

const fetchAgentsList = Effect.fn("cli.code.fetchAgentsList")(function* (
  connection: CodeServerConnection,
  rootThreadId: ThreadId,
  extraDelegatedIds: ReadonlyArray<ThreadId>,
) {
  const entries = new Map<ThreadId, AgentListEntry>();
  const family = yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.getThreadFamily]({
    threadId: rootThreadId,
  }).pipe(Effect.option);

  if (Option.isSome(family)) {
    for (const thread of family.value.threads) {
      entries.set(thread.id, {
        threadId: thread.id,
        role: thread.id === rootThreadId ? "root" : "delegated",
        title: thread.title,
        provider: thread.modelSelection.instanceId,
        model: thread.modelSelection.model,
        status: thread.status,
        branch: thread.branch,
      });
    }
  }

  for (const extraId of extraDelegatedIds) {
    if (entries.has(extraId)) continue;
    const proj = yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.getThreadProjection]({
      threadId: extraId,
    }).pipe(Effect.option);
    if (Option.isSome(proj)) {
      const t = proj.value.thread;
      const latestRun = proj.value.runs[proj.value.runs.length - 1];
      entries.set(t.id, {
        threadId: t.id,
        role: t.id === rootThreadId ? "root" : "delegated",
        title: t.title,
        provider: t.modelSelection.instanceId,
        model: t.modelSelection.model,
        status: latestRun?.status ?? "idle",
        branch: t.branch,
      });
    }
  }

  return [...entries.values()];
});

const waitForDelegatedAgents = Effect.fn("cli.code.waitForDelegatedAgents")(function* (options: {
  readonly connection: CodeServerConnection;
  readonly rootThreadId: ThreadId;
  readonly delegatedIds: ReadonlyArray<ThreadId>;
  readonly ansi: AnsiPalette;
  readonly output: NodeJS.WritableStream;
  readonly isInteractive: boolean;
}) {
  const { connection, rootThreadId, delegatedIds, ansi, output, isInteractive } = options;
  const spinner = new TerminalSpinner(isInteractive, ansi, output);
  const entries = yield* fetchAgentsList(connection, rootThreadId, delegatedIds);
  const targets = entries.filter((e) => e.threadId !== rootThreadId);
  if (targets.length === 0) {
    output.write(`${ansi.dim("No delegated agents in this session.")}\n`);
    return;
  }

  spinner.start(`Waiting for ${targets.length} delegated agent(s)…`);
  try {
    for (;;) {
      const latest = yield* fetchAgentsList(connection, rootThreadId, delegatedIds);
      const children = latest.filter((e) => e.threadId !== rootThreadId);
      const running = children.filter(
        (e) =>
          e.status === "running" ||
          e.status === "starting" ||
          e.status === "preparing" ||
          e.status === "queued",
      );
      if (running.length === 0) break;
      spinner.update(
        `Waiting for ${running.length}/${children.length} delegated agent(s): ${running.map((r) => r.provider).join(", ")}…`,
      );
      yield* Effect.sleep(Duration.millis(800));
    }
  } finally {
    spinner.stop();
  }

  const finalEntries = (yield* fetchAgentsList(connection, rootThreadId, delegatedIds)).filter(
    (e) => e.threadId !== rootThreadId,
  );
  output.write(`\n${ansi.bold("Delegated agent results:")}\n`);
  for (const entry of finalEntries) {
    const proj = yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.getThreadProjection]({
      threadId: entry.threadId,
    }).pipe(Effect.option);
    const statusBadge =
      entry.status === "completed" || entry.status === "idle"
        ? ansi.green(entry.status)
        : ansi.red(entry.status);
    output.write(
      `\n${ansi.magenta("◆")} ${ansi.bold(`${entry.provider}/${entry.model}`)} [${statusBadge}] ${ansi.dim(`(${entry.threadId.slice(0, 8)})`)}\n`,
    );
    const lastReply = Option.isSome(proj)
      ? proj.value.messages.filter((m) => m.role === "assistant").slice(-1)[0]
      : undefined;
    if (lastReply && lastReply.text.trim().length > 0) {
      output.write(renderMarkdownBlock(lastReply.text.trim(), ansi));
    } else {
      output.write(ansi.dim("  (no assistant message)\n"));
    }
  }
});

const runCodeSession = Effect.fn("cli.code.runSession")(function* (flags: {
  readonly path: string;
  readonly baseDir: Option.Option<string>;
  readonly thread: Option.Option<string>;
  readonly provider: Option.Option<string>;
  readonly model: Option.Option<string>;
  readonly mode: Option.Option<string>;
  readonly worktree: Option.Option<string>;
  readonly branch: Option.Option<string>;
  readonly title: Option.Option<string>;
  readonly prompt: Option.Option<string>;
  readonly theme: Option.Option<string>;
  readonly plain: boolean;
  readonly once: boolean;
  readonly noAutoStart: boolean;
}) {
  const output = process.stdout;
  const isInteractive = Boolean(process.stdin.isTTY && output.isTTY) && !flags.once;
  const noColor = yield* Config.option(Config.String("NO_COLOR")).pipe(
    Effect.orElseSucceed(() => Option.none()),
  );
  const ansi = makeAnsiPalette(Boolean(output.isTTY) && Option.isNone(noColor));

  yield* withCodeServerConnection(
    { baseDir: flags.baseDir, noAutoStart: flags.noAutoStart },
    (connection) =>
      Effect.gen(function* () {
        const project = yield* resolveOrCreateProject(connection, flags.path);
        let providers: ReadonlyArray<ServerProvider> = yield* fetchProviders(connection);

        let activeThreadId: ThreadId;
        let rootThreadId: ThreadId;
        let currentModelSelection: ModelSelection;
        let currentRuntimeMode: RuntimeMode = "auto-accept-edits";
        if (Option.isSome(flags.mode)) {
          const requestedMode = flags.mode.value;
          currentRuntimeMode = yield* decodeRuntimeMode(requestedMode).pipe(
            Effect.mapError(
              () =>
                new CodeCliError({
                  detail: `Unknown permission mode '${requestedMode}'. Choose: approval-required, auto-accept-edits, auto, full-access.`,
                }),
            ),
          );
        }
        let currentBranch: string | null = yield* detectGitBranch(project.workspaceRoot).pipe(
          Effect.provide(ProcessRunner.layer),
        );
        let currentWorktreePath: string | null = null;
        const spawnedDelegatedIds: Array<ThreadId> = [];
        let lastListedThreads: ReadonlyArray<(typeof ThreadListResult.Type)["threads"][number]> =
          [];

        let activeThreadTitle = `${project.title} (CLI)`;
        if (Option.isSome(flags.thread)) {
          const requestedThreadId = flags.thread.value;
          const targetId = ThreadId.make(requestedThreadId);
          const projection: OrchestrationV2ThreadProjection = yield* connection.rpc[
            ORCHESTRATION_V2_WS_METHODS.getThreadProjection
          ]({ threadId: targetId }).pipe(
            Effect.mapError(
              () => new CodeCliError({ detail: `Thread not found: ${requestedThreadId}` }),
            ),
          );
          activeThreadId = projection.thread.id;
          rootThreadId = projection.thread.id;
          activeThreadTitle = projection.thread.title;
          currentModelSelection = projection.thread.modelSelection;
          currentRuntimeMode = projection.thread.runtimeMode;
          currentBranch = projection.thread.branch ?? currentBranch;
          currentWorktreePath = projection.thread.worktreePath;
        } else {
          if (Option.isSome(flags.provider)) {
            const requestedQuery = Option.isSome(flags.model)
              ? `${flags.provider.value}/${flags.model.value}`
              : flags.provider.value;
            const auto = yield* resolveWithAutoEnable({
              connection,
              providers,
              query: requestedQuery,
              ansi,
              output,
              isInteractive,
            });
            providers = auto.providers;
          }
          const picked = pickDefaultModelSelection(providers, {
            provider: Option.getOrUndefined(flags.provider),
            model: Option.getOrUndefined(flags.model),
          });
          if ("error" in picked) {
            return yield* new CodeCliError({ detail: picked.error });
          }
          currentModelSelection = picked;

          const title = TrimmedNonEmptyString.make(
            Option.getOrElse(flags.title, () => `${project.title} (CLI)`),
          );
          activeThreadTitle = title;

          if (Option.isSome(flags.worktree)) {
            const workspaceStrategy: OrchestrationV2ThreadLaunchWorkspaceStrategy = {
              type: "worktree",
              baseRef: GitRefName.make(flags.worktree.value),
              ...(Option.isSome(flags.branch)
                ? { branch: GitRefName.make(flags.branch.value) }
                : {}),
            };
            const launched = yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.launchThread]({
              commandId: newCommandId(),
              projectId: project.id,
              title,
              modelSelection: currentModelSelection,
              runtimeMode: currentRuntimeMode,
              interactionMode: "default",
              workspaceStrategy,
            }).pipe(
              Effect.mapError(
                (cause) =>
                  new CodeCliError({ detail: `Failed to launch thread: ${String(cause)}` }),
              ),
            );
            activeThreadId = launched.threadId;
            rootThreadId = launched.threadId;
            currentBranch = launched.projection.thread.branch ?? currentBranch;
            currentWorktreePath = launched.projection.thread.worktreePath;
          } else {
            const createdId = newThreadId();
            yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
              type: "thread.create",
              createdBy: "user",
              creationSource: "server",
              commandId: newCommandId(),
              threadId: createdId,
              projectId: project.id,
              title,
              modelSelection: currentModelSelection,
              runtimeMode: currentRuntimeMode,
              interactionMode: "default",
              branch: null,
              worktreePath: null,
            }).pipe(
              Effect.mapError(
                (cause) =>
                  new CodeCliError({ detail: `Failed to create thread: ${String(cause)}` }),
              ),
            );
            activeThreadId = createdId;
            rootThreadId = createdId;
          }
        }

        if (isInteractive && !flags.plain && typeof process.stdin.setRawMode === "function") {
          const requestedTheme = Option.getOrUndefined(flags.theme)?.toLowerCase();
          const initialTheme: TuiThemeId =
            requestedTheme !== undefined &&
            (TUI_THEME_IDS as ReadonlyArray<string>).includes(requestedTheme)
              ? (requestedTheme as TuiThemeId)
              : "opencode";
          yield* runCodeTui({
            connection,
            project,
            initialProviders: providers,
            initialThreadId: activeThreadId,
            initialThreadTitle: activeThreadTitle,
            initialModelSelection: currentModelSelection,
            initialRuntimeMode: currentRuntimeMode,
            initialBranch: currentBranch,
            initialWorktreePath: currentWorktreePath,
            initialPrompt: Option.getOrUndefined(flags.prompt),
            initialTheme,
          });
          return;
        }

        const promptReader = isInteractive
          ? createPromptReader(process.stdin, output, () => providers)
          : undefined;

        const printBanner = () => {
          const card = renderHeaderCard(
            {
              projectTitle: project.title,
              workspaceRoot: currentWorktreePath ?? project.workspaceRoot,
              provider: currentModelSelection.instanceId,
              model: currentModelSelection.model,
              runtimeMode: currentRuntimeMode,
              threadId: activeThreadId,
              serverOrigin: connection.origin,
              autoStarted: connection.autoStarted,
              branch: currentBranch,
              providerCount: providers.length,
              columns: output.columns ?? 84,
            },
            ansi,
          );
          output.write(`${card}\n`);
        };

        if (isInteractive) {
          printBanner();
        }

        try {
          if (Option.isSome(flags.prompt)) {
            yield* streamActiveTurn({
              connection,
              threadId: activeThreadId,
              modelSelection: currentModelSelection,
              promptReader,
              ansi,
              output,
              isInteractive,
              sendInitial: { text: flags.prompt.value },
              activeDelegatedCount: () => spawnedDelegatedIds.length,
            });
            if (!isInteractive) {
              return;
            }
          }

          if (!isInteractive || promptReader === undefined) {
            return;
          }

          for (;;) {
            const agentTag =
              activeThreadId === rootThreadId
                ? `${currentModelSelection.instanceId}/${currentModelSelection.model}`
                : `${currentModelSelection.instanceId}/${currentModelSelection.model} ${ansi.magenta(`[${activeThreadId.slice(0, 8)}]`)}`;
            const line = yield* promptReader.readMultiline(
              `\n${ansi.cyan(agentTag)} ${ansi.bold("›")} `,
              `${ansi.dim("  …")} `,
            );
            if (line === null) {
              output.write("\n");
              break;
            }
            const trimmed = line.trim();
            if (trimmed.length === 0) continue;

            const slash = parseCodeSlashCommand(trimmed);
            if (slash !== undefined) {
              switch (slash.type) {
                case "help":
                  output.write(`\n${formatCodeHelp(ansi)}\n`);
                  continue;
                case "clear":
                  output.write("\x1b[2J\x1b[H");
                  printBanner();
                  continue;
                case "diff": {
                  const summary = yield* readGitDiffSummary(
                    currentWorktreePath ?? project.workspaceRoot,
                    ansi,
                  ).pipe(Effect.provide(ProcessRunner.layer));
                  output.write(`\n${summary}\n`);
                  continue;
                }
                case "providers": {
                  providers = yield* fetchProviders(connection);
                  const picked = yield* pickProviderAndModelInteractive({
                    connection,
                    providers,
                    currentModelSelection,
                    promptReader,
                    ansi,
                    output,
                    isInteractive,
                  });
                  providers = picked.providers;
                  if (picked.selection === undefined) {
                    output.write(
                      `\n${formatProvidersList(providers, currentModelSelection, ansi)}\n`,
                    );
                    continue;
                  }
                  const nextSelection: ModelSelection = {
                    instanceId: picked.selection.providerInstanceId,
                    model: picked.selection.model,
                  };
                  const switchResult = yield* connection.rpc[
                    ORCHESTRATION_V2_WS_METHODS.dispatchCommand
                  ]({
                    type: "thread.model-selection.set",
                    commandId: newCommandId(),
                    threadId: activeThreadId,
                    modelSelection: nextSelection,
                  }).pipe(
                    Effect.catch(() =>
                      connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
                        type: "provider.switch",
                        commandId: newCommandId(),
                        threadId: activeThreadId,
                        modelSelection: nextSelection,
                      }),
                    ),
                    Effect.result,
                  );
                  if (Result.isFailure(switchResult)) {
                    output.write(
                      `${ansi.red(`Could not switch model: ${String(switchResult.failure)}`)}\n`,
                    );
                    continue;
                  }
                  currentModelSelection = nextSelection;
                  output.write(
                    `${ansi.green("✓")} Switched to ${ansi.bold(`${picked.selection.providerLabel} (${picked.selection.providerInstanceId}/${picked.selection.model})`)}\n`,
                  );
                  continue;
                }
                case "model": {
                  providers = yield* fetchProviders(connection);
                  let resolved:
                    | {
                        readonly providerInstanceId: ModelSelection["instanceId"];
                        readonly providerLabel: string;
                        readonly model: string;
                        readonly modelName: string;
                      }
                    | { readonly error: string };
                  if (slash.query === undefined) {
                    const picked = yield* pickProviderAndModelInteractive({
                      connection,
                      providers,
                      currentModelSelection,
                      promptReader,
                      ansi,
                      output,
                      isInteractive,
                    });
                    providers = picked.providers;
                    if (picked.selection === undefined) continue;
                    resolved = picked.selection;
                  } else {
                    const auto = yield* resolveWithAutoEnable({
                      connection,
                      providers,
                      query: slash.query,
                      preferredProviderId: currentModelSelection.instanceId,
                      ansi,
                      output,
                      isInteractive,
                    });
                    providers = auto.providers;
                    resolved = auto.resolved;
                  }
                  if ("error" in resolved) {
                    output.write(`${ansi.red(resolved.error)}\n`);
                    continue;
                  }
                  const nextSelection: ModelSelection = {
                    instanceId: resolved.providerInstanceId,
                    model: resolved.model,
                  };
                  const switchResult = yield* connection.rpc[
                    ORCHESTRATION_V2_WS_METHODS.dispatchCommand
                  ]({
                    type: "thread.model-selection.set",
                    commandId: newCommandId(),
                    threadId: activeThreadId,
                    modelSelection: nextSelection,
                  }).pipe(
                    Effect.catch(() =>
                      connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
                        type: "provider.switch",
                        commandId: newCommandId(),
                        threadId: activeThreadId,
                        modelSelection: nextSelection,
                      }),
                    ),
                    Effect.result,
                  );
                  if (Result.isFailure(switchResult)) {
                    output.write(
                      `${ansi.red(`Could not switch model: ${String(switchResult.failure)}`)}\n`,
                    );
                    continue;
                  }
                  currentModelSelection = nextSelection;
                  output.write(
                    `${ansi.green("✓")} Switched to ${ansi.bold(`${resolved.providerLabel} (${resolved.providerInstanceId}/${resolved.model})`)}\n`,
                  );
                  continue;
                }
                case "delegate": {
                  providers = yield* fetchProviders(connection);
                  const auto = yield* resolveWithAutoEnable({
                    connection,
                    providers,
                    query: slash.target,
                    ansi,
                    output,
                    isInteractive,
                  });
                  providers = auto.providers;
                  const resolved = auto.resolved;
                  if ("error" in resolved) {
                    output.write(`${ansi.red(resolved.error)}\n`);
                    continue;
                  }
                  const workspaceStrategy: OrchestrationV2ThreadLaunchWorkspaceStrategy =
                    slash.worktree !== undefined
                      ? { type: "worktree", baseRef: GitRefName.make(slash.worktree) }
                      : { type: "root" };
                  const launched = yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.launchThread]({
                    commandId: newCommandId(),
                    projectId: project.id,
                    title: TrimmedNonEmptyString.make(slash.task.slice(0, 72)),
                    modelSelection: {
                      instanceId: resolved.providerInstanceId,
                      model: resolved.model,
                    },
                    runtimeMode: currentRuntimeMode,
                    interactionMode: "default",
                    workspaceStrategy,
                    initialMessage: {
                      text: slash.task,
                      attachments: [],
                    },
                  }).pipe(Effect.result);
                  if (Result.isFailure(launched)) {
                    output.write(
                      `${ansi.red(`Failed to delegate task: ${String(launched.failure)}`)}\n`,
                    );
                    continue;
                  }
                  spawnedDelegatedIds.push(launched.success.threadId);
                  output.write(
                    `${ansi.magenta("⚡")} Delegated to ${ansi.bold(`${resolved.providerInstanceId}/${resolved.model}`)} (thread ${ansi.cyan(launched.success.threadId.slice(0, 8))})${slash.worktree ? ansi.dim(` [worktree from ${slash.worktree}]`) : ""}\n` +
                      ansi.dim(
                        "  Use /agents to check status, /wait to collect results, or /switch <index> to inspect.\n",
                      ),
                  );
                  continue;
                }
                case "fanout": {
                  providers = yield* fetchProviders(connection);
                  const resolvedTargets: Array<{
                    providerInstanceId: ModelSelection["instanceId"];
                    model: string;
                  }> = [];
                  let hadError = false;
                  for (const target of slash.targets) {
                    const auto = yield* resolveWithAutoEnable({
                      connection,
                      providers,
                      query: target,
                      ansi,
                      output,
                      isInteractive,
                    });
                    providers = auto.providers;
                    const resolved = auto.resolved;
                    if ("error" in resolved) {
                      output.write(`${ansi.red(resolved.error)}\n`);
                      hadError = true;
                      break;
                    }
                    resolvedTargets.push({
                      providerInstanceId: resolved.providerInstanceId,
                      model: resolved.model,
                    });
                  }
                  if (hadError) continue;

                  output.write(
                    `\n${ansi.magenta("⚡")} Fanning out across ${ansi.bold(String(resolvedTargets.length))} providers in parallel:\n`,
                  );
                  for (const target of resolvedTargets) {
                    const workspaceStrategy: OrchestrationV2ThreadLaunchWorkspaceStrategy =
                      slash.worktree !== undefined
                        ? { type: "worktree", baseRef: GitRefName.make(slash.worktree) }
                        : { type: "root" };
                    const launched = yield* connection.rpc[
                      ORCHESTRATION_V2_WS_METHODS.launchThread
                    ]({
                      commandId: newCommandId(),
                      projectId: project.id,
                      title: TrimmedNonEmptyString.make(
                        `[${target.providerInstanceId}] ${slash.task.slice(0, 56)}`,
                      ),
                      modelSelection: {
                        instanceId: target.providerInstanceId,
                        model: target.model,
                      },
                      runtimeMode: currentRuntimeMode,
                      interactionMode: "default",
                      workspaceStrategy,
                      initialMessage: {
                        text: slash.task,
                        attachments: [],
                      },
                    }).pipe(Effect.result);
                    if (Result.isFailure(launched)) {
                      output.write(
                        `  ${ansi.red("✗")} ${target.providerInstanceId}/${target.model}: ${String(launched.failure)}\n`,
                      );
                    } else {
                      spawnedDelegatedIds.push(launched.success.threadId);
                      output.write(
                        `  ${ansi.green("✓")} ${ansi.bold(`${target.providerInstanceId}/${target.model}`)} (${ansi.cyan(launched.success.threadId.slice(0, 8))})\n`,
                      );
                    }
                  }
                  output.write(
                    ansi.dim(
                      "Run /wait to collect all replies, /agents to check status, or /switch <index> to focus one.\n",
                    ),
                  );
                  continue;
                }
                case "wait": {
                  yield* waitForDelegatedAgents({
                    connection,
                    rootThreadId,
                    delegatedIds: spawnedDelegatedIds,
                    ansi,
                    output,
                    isInteractive,
                  });
                  continue;
                }
                case "agents": {
                  const entries = yield* fetchAgentsList(
                    connection,
                    rootThreadId,
                    spawnedDelegatedIds,
                  );
                  output.write(`\n${formatAgentsList(entries, activeThreadId, ansi)}\n`);
                  continue;
                }
                case "switch": {
                  const entries = yield* fetchAgentsList(
                    connection,
                    rootThreadId,
                    spawnedDelegatedIds,
                  );
                  let targetEntry: AgentListEntry | undefined;
                  if (slash.target.toLowerCase() === "parent" || slash.target === "0") {
                    targetEntry = entries[0];
                  } else {
                    const asIndex = Number.parseInt(slash.target, 10);
                    if (Number.isFinite(asIndex) && asIndex >= 0 && asIndex < entries.length) {
                      targetEntry = entries[asIndex];
                    } else {
                      targetEntry = entries.find(
                        (e) => e.threadId === slash.target || e.threadId.startsWith(slash.target),
                      );
                    }
                  }
                  if (targetEntry === undefined) {
                    output.write(
                      `${ansi.red(`No agent matches '${slash.target}'. Run /agents to list available agents.`)}\n`,
                    );
                    continue;
                  }
                  const proj = yield* connection.rpc[
                    ORCHESTRATION_V2_WS_METHODS.getThreadProjection
                  ]({
                    threadId: targetEntry.threadId,
                  }).pipe(Effect.result);
                  if (Result.isFailure(proj)) {
                    output.write(`${ansi.red(`Could not load thread ${targetEntry.threadId}.`)}\n`);
                    continue;
                  }
                  activeThreadId = proj.success.thread.id;
                  currentModelSelection = proj.success.thread.modelSelection;
                  currentRuntimeMode = proj.success.thread.runtimeMode;
                  currentBranch = proj.success.thread.branch ?? currentBranch;
                  currentWorktreePath = proj.success.thread.worktreePath;
                  output.write(
                    `${ansi.green("✓")} Switched to ${ansi.bold(`${currentModelSelection.instanceId}/${currentModelSelection.model}`)} (${activeThreadId.slice(0, 8)}): ${proj.success.thread.title}\n`,
                  );
                  const latestMsg = proj.success.messages
                    .filter((m) => m.role === "assistant")
                    .slice(-1)[0];
                  if (latestMsg && latestMsg.text.trim().length > 0) {
                    output.write(`\n${ansi.dim("Latest reply:")}\n`);
                    output.write(renderMarkdownBlock(latestMsg.text.trim(), ansi));
                  }
                  const hasRunning = proj.success.runs.some(
                    (r) => !TERMINAL_RUN_STATUSES.has(r.status),
                  );
                  if (hasRunning) {
                    output.write(ansi.dim("Attaching to running turn…\n"));
                    yield* streamActiveTurn({
                      connection,
                      threadId: activeThreadId,
                      modelSelection: currentModelSelection,
                      promptReader,
                      ansi,
                      output,
                      isInteractive,
                      activeDelegatedCount: () => spawnedDelegatedIds.length,
                    });
                  }
                  continue;
                }
                case "threads": {
                  const listed = yield* callMcpTool(
                    connection,
                    "tempo_thread_list",
                    { projectId: project.id, limit: 15 },
                    ThreadListResult,
                  ).pipe(Effect.result);
                  if (Result.isFailure(listed)) {
                    output.write(`${ansi.red(listed.failure.message)}\n`);
                    continue;
                  }
                  lastListedThreads = listed.success.threads;
                  output.write(`\n${ansi.bold(`Recent threads in ${project.title}:`)}\n`);
                  lastListedThreads.forEach((t, idx) => {
                    const mark = t.threadId === activeThreadId ? ansi.cyan("▸") : " ";
                    output.write(
                      `  ${mark} [${idx + 1}] ${ansi.dim(t.threadId.slice(0, 8))}  ${t.status.padEnd(10)} ${ansi.dim(`${t.providerInstanceId}/${t.model}`)}  ${t.title}\n`,
                    );
                  });
                  output.write(ansi.dim("\nResume with: /resume <number | threadId>\n"));
                  continue;
                }
                case "resume": {
                  const asIndex = Number.parseInt(slash.target, 10);
                  let targetId: ThreadId | undefined;
                  if (
                    Number.isFinite(asIndex) &&
                    asIndex >= 1 &&
                    asIndex <= lastListedThreads.length
                  ) {
                    targetId = lastListedThreads[asIndex - 1]?.threadId;
                  } else {
                    const fromList = lastListedThreads.find(
                      (t) => t.threadId === slash.target || t.threadId.startsWith(slash.target),
                    );
                    targetId = fromList?.threadId ?? ThreadId.make(slash.target);
                  }
                  if (targetId === undefined) {
                    output.write(`${ansi.red(`No thread matches '${slash.target}'.`)}\n`);
                    continue;
                  }
                  const proj = yield* connection.rpc[
                    ORCHESTRATION_V2_WS_METHODS.getThreadProjection
                  ]({ threadId: targetId }).pipe(Effect.result);
                  if (Result.isFailure(proj)) {
                    output.write(`${ansi.red(`Could not load thread '${slash.target}'.`)}\n`);
                    continue;
                  }
                  activeThreadId = proj.success.thread.id;
                  rootThreadId = proj.success.thread.id;
                  currentModelSelection = proj.success.thread.modelSelection;
                  currentRuntimeMode = proj.success.thread.runtimeMode;
                  currentBranch = proj.success.thread.branch ?? currentBranch;
                  currentWorktreePath = proj.success.thread.worktreePath;
                  output.write(
                    `${ansi.green("✓")} Resumed ${ansi.bold(proj.success.thread.title)} (${currentModelSelection.instanceId}/${currentModelSelection.model}, ${activeThreadId.slice(0, 8)})\n`,
                  );
                  for (const msg of proj.success.messages.slice(-3)) {
                    const header =
                      msg.role === "assistant"
                        ? ansi.cyan("[assistant]")
                        : ansi.dim(`[${msg.role}]`);
                    output.write(`\n${header}\n`);
                    output.write(
                      msg.role === "assistant"
                        ? renderMarkdownBlock(msg.text.trim(), ansi)
                        : `${msg.text.trim()}\n`,
                    );
                  }
                  continue;
                }
                case "new": {
                  const createdId = newThreadId();
                  const title = TrimmedNonEmptyString.make(slash.title ?? `${project.title} (CLI)`);
                  const created = yield* connection.rpc[
                    ORCHESTRATION_V2_WS_METHODS.dispatchCommand
                  ]({
                    type: "thread.create",
                    createdBy: "user",
                    creationSource: "server",
                    commandId: newCommandId(),
                    threadId: createdId,
                    projectId: project.id,
                    title,
                    modelSelection: currentModelSelection,
                    runtimeMode: currentRuntimeMode,
                    interactionMode: "default",
                    branch: null,
                    worktreePath: null,
                  }).pipe(Effect.result);
                  if (Result.isFailure(created)) {
                    output.write(
                      `${ansi.red(`Could not create thread: ${String(created.failure)}`)}\n`,
                    );
                    continue;
                  }
                  activeThreadId = createdId;
                  rootThreadId = createdId;
                  currentWorktreePath = null;
                  output.write(
                    `${ansi.green("✓")} Started new thread ${ansi.cyan(createdId.slice(0, 8))} (${currentModelSelection.instanceId}/${currentModelSelection.model})\n`,
                  );
                  continue;
                }
                case "mode": {
                  if (slash.mode === undefined) {
                    output.write(`Current permission mode: ${ansi.bold(currentRuntimeMode)}\n`);
                    continue;
                  }
                  const updated = yield* connection.rpc[
                    ORCHESTRATION_V2_WS_METHODS.dispatchCommand
                  ]({
                    type: "thread.runtime-mode.set",
                    commandId: newCommandId(),
                    threadId: activeThreadId,
                    runtimeMode: slash.mode,
                  }).pipe(Effect.result);
                  if (Result.isFailure(updated)) {
                    output.write(
                      `${ansi.red(`Could not update mode: ${String(updated.failure)}`)}\n`,
                    );
                    continue;
                  }
                  currentRuntimeMode = slash.mode;
                  output.write(
                    `${ansi.green("✓")} Permission mode set to ${ansi.bold(slash.mode)}\n`,
                  );
                  continue;
                }
                case "stop": {
                  yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
                    type: "thread.stop",
                    commandId: newCommandId(),
                    threadId: activeThreadId,
                    stopDelegatedTasks: true,
                  }).pipe(Effect.ignore);
                  output.write(`${ansi.yellow("⏹ Stop requested.")}\n`);
                  continue;
                }
                case "status": {
                  output.write(
                    [
                      `${ansi.bold("Server:")}   ${connection.origin}${connection.autoStarted ? " (auto-started)" : ""}`,
                      `${ansi.bold("Project:")}  ${project.title} (${project.workspaceRoot})`,
                      `${ansi.bold("Thread:")}   ${activeThreadId}`,
                      `${ansi.bold("Model:")}    ${currentModelSelection.instanceId}/${currentModelSelection.model}`,
                      `${ansi.bold("Mode:")}     ${currentRuntimeMode}`,
                      ...(currentBranch ? [`${ansi.bold("Branch:")}   ${currentBranch}`] : []),
                      ...(currentWorktreePath
                        ? [`${ansi.bold("Worktree:")} ${currentWorktreePath}`]
                        : []),
                    ].join("\n") + "\n",
                  );
                  continue;
                }
                case "exit":
                  return;
                case "error":
                  output.write(`${ansi.red(slash.message)}\n`);
                  continue;
                case "unknown":
                  output.write(
                    `${ansi.red(`Unknown command '/${slash.name}'. Type /help for available commands.`)}\n`,
                  );
                  continue;
              }
            }

            yield* streamActiveTurn({
              connection,
              threadId: activeThreadId,
              modelSelection: currentModelSelection,
              promptReader,
              ansi,
              output,
              isInteractive,
              sendInitial: { text: trimmed },
              activeDelegatedCount: () => spawnedDelegatedIds.length,
            });
          }
        } finally {
          promptReader?.close();
        }
      }),
  );
});

export const codeCommand = Command.make("code", {
  baseDir: baseDirFlag,
  path: Argument.String("path").pipe(
    Argument.withDescription("Project directory or project id to work in (defaults to .)."),
    Argument.withDefault("."),
  ),
  thread: Flag.String("thread").pipe(
    Flag.withDescription("Attach to an existing thread id instead of starting a new one."),
    Flag.optional,
  ),
  provider: Flag.String("provider").pipe(
    Flag.withDescription("Provider instance id (e.g. claudeAgent, codex, cursor, opencode)."),
    Flag.optional,
  ),
  model: Flag.String("model").pipe(
    Flag.withDescription("Model slug (e.g. claude-sonnet-4-5, gpt-5.4)."),
    Flag.optional,
  ),
  mode: Flag.String("mode").pipe(
    Flag.withDescription(
      "Runtime permission mode: approval-required, auto-accept-edits, auto, or full-access.",
    ),
    Flag.optional,
  ),
  worktree: Flag.String("worktree").pipe(
    Flag.withDescription("Start in a new git worktree branched from this ref."),
    Flag.optional,
  ),
  branch: Flag.String("branch").pipe(
    Flag.withDescription("Branch name for the new worktree."),
    Flag.optional,
  ),
  title: Flag.String("title").pipe(Flag.withDescription("Initial thread title."), Flag.optional),
  prompt: Flag.String("prompt").pipe(
    Flag.withAlias("p"),
    Flag.withDescription("Send an initial prompt immediately on launch."),
    Flag.optional,
  ),
  theme: Flag.String("theme").pipe(
    Flag.withDescription("TUI theme: opencode, tokyonight, catppuccin, gruvbox, nord, or light."),
    Flag.optional,
  ),
  plain: Flag.Boolean("plain").pipe(
    Flag.withDescription("Use the plain scrollback REPL instead of the full-screen TUI."),
    Flag.withDefault(false),
  ),
  once: Flag.Boolean("once").pipe(
    Flag.withDescription(
      "Run the initial --prompt non-interactively and exit when the turn finishes.",
    ),
    Flag.withDefault(false),
  ),
  noAutoStart: Flag.Boolean("no-auto-start").pipe(
    Flag.withDescription(
      "Fail instead of auto-starting a local Tempo server when none is running.",
    ),
    Flag.withDefault(false),
  ),
}).pipe(
  Command.withShortDescription("Open the interactive Tempo CLI coding agent in your terminal."),
  Command.withDescription(
    "Open an interactive multi-provider coding agent in your terminal, connected to Tempo's orchestration server (auto-started if needed). Supports streaming Markdown, live tool/subagent status, approvals, Tab completion, /providers, /model, /delegate, /fanout, /wait, /agents, /switch, /diff, and /resume.",
  ),
  Command.withHandler((flags) => runCodeSession(flags).pipe(reportCodeErrors)),
);
