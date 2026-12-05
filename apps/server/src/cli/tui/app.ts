// @effect-diagnostics nodeBuiltinImport:off
import * as NodeCrypto from "node:crypto";

import {
  CommandId,
  GitRefName,
  MessageId,
  ORCHESTRATION_V2_WS_METHODS,
  ProjectId,
  RuntimeMode,
  ThreadId,
  TrimmedNonEmptyString,
  WS_METHODS,
  type ModelSelection,
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2ThreadLaunchWorkspaceStrategy,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2TurnItem,
  type ProviderApprovalDecision,
  type ServerProvider,
} from "@drgloo/contracts";
import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ProcessRunner from "../../processRunner.ts";
import type { CodeServerConnection } from "../codeClient.ts";
import {
  parseCodeSlashCommand,
  resolveProviderModelSelection,
  sortProvidersForPicker,
} from "../codeFormatting.ts";
import { parseTerminalInput, type TuiInputEvent } from "./inputParser.ts";
import {
  filterModalItems,
  renderTuiFrame,
  type TuiModalItem,
  type TuiModalState,
  type TuiRenderState,
  type TuiSidebarAgent,
  type TuiSidebarFile,
  type TuiTranscriptEntry,
} from "./layout.ts";
import { AlternateScreen } from "./screen.ts";
import { TUI_THEME_IDS, TUI_THEMES, type TuiThemeId } from "./themes.ts";

const TERMINAL_RUN_STATUSES = new Set([
  "completed",
  "failed",
  "cancelled",
  "interrupted",
  "rolled_back",
]);

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;

const SLASH_SUGGESTIONS: ReadonlyArray<{ readonly command: string; readonly description: string }> =
  [
    { command: "/model", description: "Open provider & model picker (Ctrl+O)" },
    { command: "/providers", description: "Browse all providers & models" },
    { command: "/delegate", description: "Launch a parallel agent: /delegate <provider> <task>" },
    {
      command: "/fanout",
      description: "Run multiple providers in parallel: /fanout <p1,p2> <task>",
    },
    { command: "/agents", description: "Switch between active & delegated agents" },
    { command: "/wait", description: "Collect final replies from delegated agents" },
    { command: "/threads", description: "Browse & resume recent project sessions" },
    { command: "/theme", description: "Switch TUI color theme" },
    { command: "/mode", description: "Switch permission mode" },
    { command: "/diff", description: "Refresh workspace git diff summary" },
    { command: "/new", description: "Start a fresh session (Ctrl+N)" },
    { command: "/clear", description: "Clear transcript view" },
    { command: "/stop", description: "Stop the running agent (Ctrl+C)" },
    { command: "/help", description: "Show commands & shortcuts" },
    { command: "/exit", description: "Quit Tempo Code (Ctrl+Q)" },
  ];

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

const ToolResult = Schema.Struct({
  isError: Schema.optional(Schema.Boolean),
  structuredContent: Schema.optional(Schema.Unknown),
  content: Schema.optional(
    Schema.Array(Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) })),
  ),
});

const decodeToolResult = Schema.decodeUnknownEffect(ToolResult);
const decodeThreadListResult = Schema.decodeUnknownEffect(ThreadListResult);

const newCommandId = () => CommandId.make(NodeCrypto.randomUUID());
const newMessageId = () => MessageId.make(NodeCrypto.randomUUID());
const newThreadId = () => ThreadId.make(NodeCrypto.randomUUID());

function formatActivityLine(
  item: OrchestrationV2TurnItem,
): { text: string; status: string } | undefined {
  switch (item.type) {
    case "command_execution": {
      const cmd = item.input.replaceAll(/\s+/g, " ").trim().slice(0, 80);
      const badge =
        item.exitCode !== undefined
          ? item.exitCode === 0
            ? " ✓"
            : ` ✗ (exit ${item.exitCode})`
          : " …";
      const extra =
        item.exitCode !== undefined && item.exitCode !== 0 && item.output
          ? `\n  ${item.output.trim().split("\n").slice(-2).join("\n  ")}`
          : "";
      return {
        text: `$ ${cmd}${badge}${extra}`,
        status:
          item.exitCode === 0 ? "completed" : item.exitCode !== undefined ? "failed" : "running",
      };
    }
    case "file_change": {
      const stats =
        item.additions !== undefined || item.deletions !== undefined
          ? ` (+${item.additions ?? 0} -${item.deletions ?? 0})`
          : "";
      return { text: `✎ ${item.fileName}${stats}`, status: item.status };
    }
    case "file_search":
      return { text: `⌕ search ${item.pattern ?? "files"}`, status: item.status };
    case "web_search":
      return { text: `⌕ web ${item.patterns?.[0] ?? ""}`.trim(), status: item.status };
    case "dynamic_tool":
      return { text: `⚙ ${item.toolName ?? "tool"}`, status: item.status };
    case "todo_list": {
      if (item.steps.length === 0) return undefined;
      const lines = item.steps.slice(0, 6).map((s) => {
        const icon = s.status === "completed" ? "☑" : s.status === "running" ? "▸" : "☐";
        return `${icon} ${s.text}`;
      });
      return { text: lines.join("\n"), status: item.status };
    }
    case "subagent": {
      const child = item.childThreadId ? ` (${item.childThreadId.slice(0, 8)})` : "";
      const summary = item.prompt.replaceAll(/\s+/g, " ").trim().slice(0, 64);
      return {
        text: `⚡ ${item.providerInstanceId}${child} [${item.status}] ${summary}`,
        status: item.status,
      };
    }
    case "thread_created":
      return {
        text: `↳ Spawned ${item.targetProviderInstanceId}/${item.targetModel} (${item.targetThreadId.slice(0, 8)})`,
        status: "completed",
      };
    default:
      return undefined;
  }
}

export interface RunTuiAppOptions {
  readonly connection: CodeServerConnection;
  readonly project: {
    readonly id: ProjectId;
    readonly title: string;
    readonly workspaceRoot: string;
  };
  readonly initialProviders: ReadonlyArray<ServerProvider>;
  readonly initialThreadId: ThreadId;
  readonly initialThreadTitle: string;
  readonly initialModelSelection: ModelSelection;
  readonly initialRuntimeMode: RuntimeMode;
  readonly initialBranch: string | null;
  readonly initialWorktreePath: string | null;
  readonly initialPrompt?: string | undefined;
  readonly initialTheme?: TuiThemeId | undefined;
}

export const runCodeTui = Effect.fn("cli.code.tui.run")(function* (options: RunTuiAppOptions) {
  const input = process.stdin;
  const output = process.stdout;
  const screen = new AlternateScreen(output);
  const exitDeferred = yield* Deferred.make<void>();
  const runEffect = Effect.runPromiseWith(
    yield* Effect.context<Scope.Scope | ChildProcessSpawner.ChildProcessSpawner>(),
  );

  let themeId: TuiThemeId = options.initialTheme ?? "opencode";
  let providers: ReadonlyArray<ServerProvider> = options.initialProviders;
  let rootThreadId: ThreadId = options.initialThreadId;
  let activeThreadId: ThreadId = options.initialThreadId;
  let threadTitle: string = options.initialThreadTitle;
  let currentModelSelection: ModelSelection = options.initialModelSelection;
  let currentRuntimeMode: RuntimeMode = options.initialRuntimeMode;
  let currentBranch: string | null = options.initialBranch;
  let currentWorktreePath: string | null = options.initialWorktreePath;
  let sidebarOpen = true;

  let entries: Array<TuiTranscriptEntry> = [];
  let scrollOffset = 0;
  let maxScroll = 0;
  let running = false;
  let runStartedAt = 0;
  let statusLabel = "Thinking…";
  let spinnerIdx = 0;

  let inputText = "";
  let inputCursor = 0;
  const inputHistory: Array<string> = [];
  let historyIndex = -1;

  let modal: TuiModalState | undefined;
  let toast: TuiRenderState["toast"] | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  const spawnedDelegatedIds: Array<ThreadId> = [];
  let agents: Array<TuiSidebarAgent> = [];
  let modifiedFiles: Array<TuiSidebarFile> = [];

  // Per-thread streaming state
  let activeSubFiber: Fiber.Fiber<void, unknown> | undefined;
  const turnItemsByRequestId = new Map<string, OrchestrationV2TurnItem>();
  const handledRequestIds = new Set<string>();
  const messageEntryIndex = new Map<string, number>();
  const activityEntryIndex = new Map<string, number>();
  let activeRunId: string | undefined;
  let turnToolCount = 0;
  let turnEditCount = 0;

  const computeSlashSuggestions = () => {
    if (!inputText.startsWith("/") || inputText.includes(" ") || inputText.includes("\n")) {
      return [];
    }
    const lower = inputText.toLowerCase();
    return SLASH_SUGGESTIONS.filter((s) => s.command.startsWith(lower));
  };

  const render = () => {
    const readyCount = providers.filter(
      (p) => p.enabled && p.status === "ready" && p.models.length > 0,
    ).length;
    const result = renderTuiFrame({
      rows: output.rows || 24,
      cols: output.columns || 80,
      theme: TUI_THEMES[themeId],
      projectTitle: options.project.title,
      workspaceRoot: currentWorktreePath ?? options.project.workspaceRoot,
      branch: currentBranch,
      serverOrigin: options.connection.origin,
      autoStarted: options.connection.autoStarted,
      threadId: activeThreadId,
      threadTitle,
      provider: currentModelSelection.instanceId,
      model: currentModelSelection.model,
      runtimeMode: currentRuntimeMode,
      providerCount: providers.length,
      readyProviderCount: readyCount,
      sidebarOpen,
      entries,
      scrollOffset,
      running,
      spinnerFrame: SPINNER_FRAMES[spinnerIdx] ?? "⠋",
      statusLabel,
      inputText,
      inputCursor,
      slashSuggestions: computeSlashSuggestions(),
      agents,
      modifiedFiles,
      modal,
      toast,
    });
    maxScroll = result.maxScroll;
    if (scrollOffset > maxScroll) scrollOffset = maxScroll;
    screen.render(result.frame);
  };

  const showToast = (text: string, tone: "info" | "success" | "warning" | "error" = "info") => {
    toast = { text, tone };
    if (toastTimer !== undefined) clearTimeout(toastTimer);
    // @effect-diagnostics-next-line globalTimers:off -- Toast auto-dismiss timer cleared on teardown.
    toastTimer = setTimeout(() => {
      toast = undefined;
      render();
    }, 3500);
    render();
  };

  const appendSystem = (text: string) => {
    entries.push({ id: `sys:${NodeCrypto.randomUUID()}`, kind: "system", text });
    scrollOffset = 0;
    render();
  };

  const appendError = (text: string) => {
    entries.push({ id: `err:${NodeCrypto.randomUUID()}`, kind: "error", text });
    scrollOffset = 0;
    render();
  };

  const refreshGitFiles = Effect.fn("cli.code.tui.refreshGitFiles")(function* () {
    const cwd = currentWorktreePath ?? options.project.workspaceRoot;
    const runner = yield* ProcessRunner.ProcessRunner;
    const res = yield* runner
      .run({ command: "git", args: ["status", "--short"], cwd })
      .pipe(Effect.option);
    if (Option.isSome(res) && res.value.code === 0) {
      modifiedFiles = res.value.stdout
        .split("\n")
        .filter((l) => l.trim().length > 0)
        .map((l) => ({ code: l.slice(0, 2), path: l.slice(3).trim() }));
      render();
    }
  });

  const refreshAgents = Effect.fn("cli.code.tui.refreshAgents")(function* () {
    const next: Array<TuiSidebarAgent> = [];
    const seen = new Set<string>();
    const family = yield* options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.getThreadFamily]({
      threadId: rootThreadId,
    }).pipe(Effect.option);

    if (Option.isSome(family)) {
      for (const t of family.value.threads) {
        seen.add(t.id);
        next.push({
          index: next.length,
          threadId: t.id,
          provider: t.modelSelection.instanceId,
          model: t.modelSelection.model,
          status: t.status,
          title: t.title,
          active: t.id === activeThreadId,
        });
      }
    }

    for (const id of spawnedDelegatedIds) {
      if (seen.has(id)) continue;
      const proj = yield* options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.getThreadProjection]({
        threadId: id,
      }).pipe(Effect.option);
      if (Option.isSome(proj)) {
        const t = proj.value.thread;
        const lastRun = proj.value.runs[proj.value.runs.length - 1];
        seen.add(t.id);
        next.push({
          index: next.length,
          threadId: t.id,
          provider: t.modelSelection.instanceId,
          model: t.modelSelection.model,
          status: lastRun?.status ?? "idle",
          title: t.title,
          active: t.id === activeThreadId,
        });
      }
    }

    agents = next;
    render();
  });

  const refreshProviders = Effect.fn("cli.code.tui.refreshProviders")(function* () {
    const config = yield* options.connection.rpc[WS_METHODS.serverGetConfig]({}).pipe(
      Effect.option,
    );
    if (Option.isSome(config)) {
      providers = config.value.providers;
      render();
    }
  });

  const enableProvider = Effect.fn("cli.code.tui.enableProvider")(function* (
    provider: ServerProvider,
  ) {
    const label = provider.displayName ?? provider.instanceId;
    showToast(`Enabling ${label} and loading models…`, "info");
    if (!provider.enabled || provider.status === "disabled") {
      const settings = yield* options.connection.rpc[WS_METHODS.serverGetSettings]({}).pipe(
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
      yield* options.connection.rpc[WS_METHODS.serverUpdateSettings]({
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

    yield* options.connection.rpc[WS_METHODS.serverRefreshProviders]({
      instanceId: provider.instanceId,
      fresh: true,
      refreshModels: true,
    }).pipe(Effect.ignore);

    yield* refreshProviders();
    return providers.find((p) => p.instanceId === provider.instanceId) ?? provider;
  });

  const loadProjectionIntoTranscript = (proj: OrchestrationV2ThreadProjection) => {
    entries = [];
    messageEntryIndex.clear();
    activityEntryIndex.clear();
    turnItemsByRequestId.clear();

    threadTitle = proj.thread.title;
    currentModelSelection = proj.thread.modelSelection;
    currentRuntimeMode = proj.thread.runtimeMode;
    currentBranch = proj.thread.branch ?? currentBranch;
    currentWorktreePath = proj.thread.worktreePath;

    for (const item of proj.turnItems) {
      if (item.type === "approval_request" || item.type === "user_input_request") {
        turnItemsByRequestId.set(item.requestId, item);
      }
    }

    for (const msg of proj.messages) {
      if (msg.role === "user") {
        messageEntryIndex.set(msg.id, entries.length);
        entries.push({ id: msg.id, kind: "user", text: msg.text });
      } else if (msg.role === "assistant") {
        messageEntryIndex.set(msg.id, entries.length);
        entries.push({
          id: msg.id,
          kind: "assistant",
          header: `${proj.thread.modelSelection.instanceId}/${proj.thread.modelSelection.model}`,
          text: msg.text,
        });
      }
    }

    const activeRun = proj.runs.find((r) => !TERMINAL_RUN_STATUSES.has(r.status));
    activeRunId = activeRun?.id;
    running = activeRun !== undefined;
    statusLabel = running ? "Working…" : "Ready";
    scrollOffset = 0;

    for (const req of proj.runtimeRequests) {
      if (req.status === "pending") {
        openRuntimeRequestModal(req);
      }
    }
    render();
  };

  const openRuntimeRequestModal = (req: OrchestrationV2RuntimeRequest) => {
    if (req.status !== "pending" || handledRequestIds.has(req.id)) return;
    handledRequestIds.add(req.id);
    const item = turnItemsByRequestId.get(req.id);
    if (req.kind === "user_input" && item?.type === "user_input_request") {
      const firstQ = item.questions[0];
      if (firstQ !== undefined) {
        modal = {
          kind: "question",
          requestId: req.id,
          question: firstQ.question,
          options: firstQ.options ?? [],
          selectedIndex: 0,
          customInput: "",
        };
        render();
        return;
      }
    }
    const approvalItem = item?.type === "approval_request" ? item : undefined;
    modal = {
      kind: "approval",
      requestId: req.id,
      requestKind: req.kind,
      prompt: approvalItem?.prompt ?? approvalItem?.reason ?? `Allow ${req.kind}?`,
      selectedIndex: 0,
    };
    render();
  };

  const attachThreadSubscription = Effect.fn("cli.code.tui.attachThreadSubscription")(function* (
    targetThreadId: ThreadId,
  ) {
    if (activeSubFiber !== undefined) {
      yield* Fiber.interrupt(activeSubFiber);
      activeSubFiber = undefined;
    }

    const stream = options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.subscribeThread]({
      threadId: targetThreadId,
    });

    activeSubFiber = yield* stream.pipe(
      Stream.runForEach((frame) =>
        Effect.gen(function* () {
          if (targetThreadId !== activeThreadId) return;

          if (frame.kind === "snapshot") {
            loadProjectionIntoTranscript(frame.projection);
            return;
          }

          if (frame.kind === "text-delta") {
            if (frame.target === "message") {
              const existingIdx = messageEntryIndex.get(frame.id);
              if (existingIdx !== undefined) {
                const current = entries[existingIdx];
                if (current && current.text.length <= frame.offset) {
                  entries[existingIdx] = { ...current, text: `${current.text}${frame.chunk}` };
                }
              } else {
                messageEntryIndex.set(frame.id, entries.length);
                entries.push({
                  id: frame.id,
                  kind: "assistant",
                  header: `${currentModelSelection.instanceId}/${currentModelSelection.model}`,
                  text: frame.chunk,
                });
              }
              render();
            }
            return;
          }

          if (frame.kind === "event") {
            const event = frame.event;
            switch (event.type) {
              case "run.created": {
                activeRunId = event.payload.id;
                running = true;
                runStartedAt = yield* Clock.currentTimeMillis;
                turnToolCount = 0;
                turnEditCount = 0;
                statusLabel = "Thinking…";
                render();
                break;
              }
              case "run.updated": {
                const run = event.payload;
                if (activeRunId === undefined || run.id === activeRunId) {
                  activeRunId = run.id;
                  if (TERMINAL_RUN_STATUSES.has(run.status)) {
                    running = false;
                    const nowMs = yield* Clock.currentTimeMillis;
                    const elapsedSec =
                      runStartedAt > 0 ? ((nowMs - runStartedAt) / 1000).toFixed(1) : undefined;
                    if (run.status === "completed") {
                      const lastAssistantIdx = entries.findLastIndex((e) => e.kind === "assistant");
                      if (lastAssistantIdx !== -1 && elapsedSec !== undefined) {
                        const existing = entries[lastAssistantIdx];
                        if (existing) {
                          const parts = [`✓ ${elapsedSec}s`];
                          if (turnToolCount > 0) parts.push(`${turnToolCount} tools`);
                          if (turnEditCount > 0) parts.push(`${turnEditCount} edits`);
                          entries[lastAssistantIdx] = {
                            ...existing,
                            footer: parts.join(" · "),
                          };
                        }
                      }
                    } else if (run.status === "failed") {
                      appendError("Run failed.");
                    } else if (run.status === "interrupted" || run.status === "cancelled") {
                      appendSystem(`Run ${run.status}.`);
                    }
                    render();
                    void runEffect(
                      Effect.all([
                        refreshGitFiles().pipe(Effect.provide(ProcessRunner.layer)),
                        refreshAgents(),
                      ]).pipe(Effect.ignore),
                    );
                  }
                }
                break;
              }
              case "message.updated": {
                const msg = event.payload;
                if (msg.role === "user" || msg.role === "assistant") {
                  const existingIdx = messageEntryIndex.get(msg.id);
                  if (existingIdx !== undefined) {
                    const prev = entries[existingIdx];
                    if (prev) {
                      entries[existingIdx] = { ...prev, text: msg.text };
                    }
                  } else {
                    messageEntryIndex.set(msg.id, entries.length);
                    entries.push({
                      id: msg.id,
                      kind: msg.role,
                      header:
                        msg.role === "assistant"
                          ? `${currentModelSelection.instanceId}/${currentModelSelection.model}`
                          : undefined,
                      text: msg.text,
                    });
                  }
                  render();
                }
                break;
              }
              case "turn-item.updated": {
                const item = event.payload;
                if (item.type === "approval_request" || item.type === "user_input_request") {
                  turnItemsByRequestId.set(item.requestId, item);
                  break;
                }
                if (item.type === "reasoning") {
                  statusLabel = "Thinking…";
                  render();
                  break;
                }
                if (
                  item.type === "proposed_plan" &&
                  !item.streaming &&
                  item.markdown.trim().length > 0
                ) {
                  const idx = activityEntryIndex.get(item.id);
                  if (idx === undefined) {
                    activityEntryIndex.set(item.id, entries.length);
                    entries.push({ id: item.id, kind: "plan", text: item.markdown });
                    render();
                  }
                  break;
                }
                if (item.type === "error") {
                  appendError(item.failure.message);
                  break;
                }
                if (item.type === "file_change") {
                  turnEditCount += 1;
                  turnToolCount += 1;
                  statusLabel = `Editing ${item.fileName}…`;
                } else if (item.type === "command_execution") {
                  turnToolCount += 1;
                  statusLabel = "Running command…";
                } else if (item.type === "dynamic_tool") {
                  turnToolCount += 1;
                  statusLabel = `Running ${item.toolName ?? "tool"}…`;
                } else if (item.type === "subagent") {
                  statusLabel = `Delegating to ${item.providerInstanceId}…`;
                }
                const formatted = formatActivityLine(item);
                if (formatted !== undefined) {
                  const idx = activityEntryIndex.get(item.id);
                  if (idx !== undefined) {
                    entries[idx] = {
                      id: item.id,
                      kind: "activity",
                      text: formatted.text,
                      status: formatted.status,
                    };
                  } else {
                    activityEntryIndex.set(item.id, entries.length);
                    entries.push({
                      id: item.id,
                      kind: "activity",
                      text: formatted.text,
                      status: formatted.status,
                    });
                  }
                  render();
                }
                break;
              }
              case "subagent.updated": {
                const sub = event.payload;
                const key = `sub:${sub.id}`;
                const summary = (sub.title ?? sub.prompt)
                  .replaceAll(/\s+/g, " ")
                  .trim()
                  .slice(0, 64);
                const text = `⚡ Agent ${sub.providerInstanceId}${sub.model ? `/${sub.model}` : ""} [${sub.status}]: ${summary}`;
                const idx = activityEntryIndex.get(key);
                if (idx !== undefined) {
                  entries[idx] = { id: key, kind: "activity", text, status: sub.status };
                } else {
                  activityEntryIndex.set(key, entries.length);
                  entries.push({ id: key, kind: "activity", text, status: sub.status });
                }
                render();
                void runEffect(refreshAgents().pipe(Effect.ignore));
                break;
              }
              case "runtime-request.updated": {
                openRuntimeRequestModal(event.payload);
                break;
              }
              default:
                break;
            }
          }
        }),
      ),
      Effect.ignoreCause,
      Effect.forkScoped,
    );
  });

  const switchModel = Effect.fn("cli.code.tui.switchModel")(function* (
    next: ModelSelection,
    label: string,
  ) {
    const res = yield* options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
      type: "thread.model-selection.set",
      commandId: newCommandId(),
      threadId: activeThreadId,
      modelSelection: next,
    }).pipe(
      Effect.catch(() =>
        options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
          type: "provider.switch",
          commandId: newCommandId(),
          threadId: activeThreadId,
          modelSelection: next,
        }),
      ),
      Effect.result,
    );
    if (Result.isFailure(res)) {
      showToast(`Could not switch model: ${String(res.failure)}`, "error");
      return;
    }
    currentModelSelection = next;
    showToast(`Switched to ${label}`, "success");
    yield* refreshAgents();
  });

  const openProvidersModal = () => {
    const sorted = sortProvidersForPicker(providers);
    const items: Array<TuiModalItem<ServerProvider>> = sorted.map((p) => {
      const enabled = p.enabled && p.status !== "disabled";
      const dot = !enabled ? "○" : p.status === "ready" ? "●" : p.status === "warning" ? "◐" : "○";
      const statusDetail = enabled
        ? `${p.status}, ${p.models.length} ${p.models.length === 1 ? "model" : "models"}`
        : "disabled (Enter to enable)";
      return {
        id: p.instanceId,
        label: `${dot} ${p.displayName ?? p.instanceId}`,
        badge: p.instanceId === currentModelSelection.instanceId ? "[active]" : undefined,
        detail: `(${p.instanceId}) ${statusDetail}`,
        searchText: `${p.instanceId} ${p.driver} ${p.displayName ?? ""}`,
        value: p,
      };
    });
    const initialIdx = Math.max(
      0,
      sorted.findIndex((p) => p.instanceId === currentModelSelection.instanceId),
    );
    modal = {
      kind: "list",
      modalId: "providers",
      title: "Select Provider",
      subtitle: `${sorted.length} providers available · Enter to browse models`,
      items,
      query: "",
      cursor: initialIdx,
    };
    render();
  };

  const openModelsModal = (provider: ServerProvider) => {
    const items: Array<TuiModalItem<{ provider: ServerProvider; slug: string; name: string }>> =
      provider.models.map((m) => ({
        id: m.slug,
        label: m.slug,
        badge:
          provider.instanceId === currentModelSelection.instanceId &&
          m.slug === currentModelSelection.model
            ? "[active]"
            : undefined,
        detail: m.name !== m.slug ? m.name : undefined,
        searchText: `${m.slug} ${m.name}`,
        value: { provider, slug: m.slug, name: m.name },
      }));
    const initialIdx = Math.max(
      0,
      provider.models.findIndex(
        (m) =>
          provider.instanceId === currentModelSelection.instanceId &&
          m.slug === currentModelSelection.model,
      ),
    );
    modal = {
      kind: "list",
      modalId: "models",
      title: `Models · ${provider.displayName ?? provider.instanceId}`,
      subtitle: `${provider.models.length} models · ← Back to providers`,
      items,
      query: "",
      cursor: initialIdx,
      allowBack: true,
    };
    render();
  };

  const openThemeModal = () => {
    const items: Array<TuiModalItem<TuiThemeId>> = TUI_THEME_IDS.map((id) => ({
      id,
      label: TUI_THEMES[id].name,
      badge: id === themeId ? "[active]" : undefined,
      detail: id,
      value: id,
    }));
    modal = {
      kind: "list",
      modalId: "themes",
      title: "Select Theme",
      items,
      query: "",
      cursor: Math.max(0, TUI_THEME_IDS.indexOf(themeId)),
    };
    render();
  };

  const openModeModal = () => {
    const modes: ReadonlyArray<{ mode: RuntimeMode; desc: string }> = [
      { mode: "approval-required", desc: "Ask before every tool or edit" },
      { mode: "auto-accept-edits", desc: "Auto-approve file edits, ask for shell commands" },
      { mode: "auto", desc: "Smart approval policy" },
      { mode: "full-access", desc: "Full autonomy with no approval prompts" },
    ];
    modal = {
      kind: "list",
      modalId: "modes",
      title: "Permission Mode",
      items: modes.map((m) => ({
        id: m.mode,
        label: m.mode,
        badge: m.mode === currentRuntimeMode ? "[active]" : undefined,
        detail: m.desc,
        value: m.mode,
      })),
      query: "",
      cursor: Math.max(
        0,
        modes.findIndex((m) => m.mode === currentRuntimeMode),
      ),
    };
    render();
  };

  const openAgentsModal = Effect.fn("cli.code.tui.openAgentsModal")(function* () {
    yield* refreshAgents();
    modal = {
      kind: "list",
      modalId: "agents",
      title: "Active & Delegated Agents",
      subtitle: "Enter to focus an agent thread",
      items: agents.map((a) => ({
        id: a.threadId,
        label: `[${a.index}] ${a.provider}/${a.model}`,
        badge: a.active ? "[active]" : a.status,
        detail: `${a.title.slice(0, 40)} (${a.threadId.slice(0, 8)})`,
        value: a.threadId,
      })),
      query: "",
      cursor: Math.max(
        0,
        agents.findIndex((a) => a.active),
      ),
    };
    render();
  });

  const openThreadsModal = Effect.fn("cli.code.tui.openThreadsModal")(function* () {
    const raw = yield* options.connection.mcp
      .call("tempo_thread_list", { projectId: options.project.id, limit: 25 })
      .pipe(Effect.option);
    if (Option.isNone(raw)) {
      showToast("Could not list project threads.", "error");
      return;
    }
    const decoded = yield* decodeToolResult(raw.value).pipe(Effect.option);
    if (Option.isNone(decoded) || decoded.value.isError) {
      showToast("Could not list project threads.", "error");
      return;
    }
    const list = yield* decodeThreadListResult(decoded.value.structuredContent).pipe(Effect.option);
    if (Option.isNone(list)) {
      showToast("Could not decode project threads.", "error");
      return;
    }
    modal = {
      kind: "list",
      modalId: "threads",
      title: `Sessions · ${options.project.title}`,
      subtitle: "Enter to resume session",
      items: list.value.threads.map((t) => ({
        id: t.threadId,
        label: t.title,
        badge: t.threadId === activeThreadId ? "[active]" : t.status,
        detail: `${t.providerInstanceId}/${t.model} · ${t.threadId.slice(0, 8)}`,
        value: t.threadId,
      })),
      query: "",
      cursor: 0,
    };
    render();
  });

  const openCommandPalette = () => {
    const items: Array<TuiModalItem<string>> = [
      {
        id: "models",
        label: "Switch Provider / Model",
        badge: "Ctrl+O",
        detail: "Browse all providers & models",
        value: "models",
      },
      {
        id: "sidebar",
        label: sidebarOpen ? "Hide Sidebar" : "Show Sidebar",
        badge: "Ctrl+B",
        detail: "Toggle right context panel",
        value: "sidebar",
      },
      {
        id: "agents",
        label: "Switch Active Agent",
        detail: "Inspect or steer delegated agents",
        value: "agents",
      },
      {
        id: "threads",
        label: "Resume Session",
        detail: "Switch to a recent thread in this project",
        value: "threads",
      },
      {
        id: "new",
        label: "New Session",
        badge: "Ctrl+N",
        detail: "Start a fresh thread",
        value: "new",
      },
      {
        id: "theme",
        label: "Switch Theme",
        detail: `Current: ${TUI_THEMES[themeId].name}`,
        value: "theme",
      },
      {
        id: "mode",
        label: "Permission Mode",
        detail: `Current: ${currentRuntimeMode}`,
        value: "mode",
      },
      { id: "diff", label: "Workspace Diff", detail: "Refresh git status & diff", value: "diff" },
      {
        id: "stop",
        label: "Stop Active Run",
        badge: "Ctrl+C",
        detail: "Interrupt the running agent",
        value: "stop",
      },
      {
        id: "quit",
        label: "Quit Tempo Code",
        badge: "Ctrl+Q",
        detail: "Exit terminal agent",
        value: "quit",
      },
    ];
    modal = {
      kind: "list",
      modalId: "palette",
      title: "Command Palette",
      items,
      query: "",
      cursor: 0,
    };
    render();
  };

  const createNewThread = Effect.fn("cli.code.tui.createNewThread")(function* (titleArg?: string) {
    const createdId = newThreadId();
    const title = TrimmedNonEmptyString.make(titleArg ?? `${options.project.title} (CLI)`);
    const created = yield* options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
      type: "thread.create",
      createdBy: "user",
      creationSource: "server",
      commandId: newCommandId(),
      threadId: createdId,
      projectId: options.project.id,
      title,
      modelSelection: currentModelSelection,
      runtimeMode: currentRuntimeMode,
      interactionMode: "default",
      branch: null,
      worktreePath: null,
    }).pipe(Effect.result);
    if (Result.isFailure(created)) {
      showToast(`Could not create thread: ${String(created.failure)}`, "error");
      return;
    }
    activeThreadId = createdId;
    rootThreadId = createdId;
    threadTitle = title;
    entries = [];
    yield* attachThreadSubscription(createdId);
    yield* refreshAgents();
    showToast(`Started new session (${createdId.slice(0, 8)})`, "success");
  });

  const dispatchMessage = Effect.fn("cli.code.tui.dispatchMessage")(function* (text: string) {
    running = true;
    runStartedAt = yield* Clock.currentTimeMillis;
    statusLabel = "Thinking…";
    scrollOffset = 0;
    render();
    const sent = yield* options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
      type: "message.dispatch",
      createdBy: "user",
      creationSource: "server",
      commandId: newCommandId(),
      threadId: activeThreadId,
      messageId: newMessageId(),
      text,
      attachments: [],
      dispatchMode: { type: "start_immediately" },
    }).pipe(Effect.result);
    if (Result.isFailure(sent)) {
      running = false;
      appendError(`Failed to send message: ${String(sent.failure)}`);
    }
  });

  const handleSubmit = Effect.fn("cli.code.tui.handleSubmit")(function* (rawInput: string) {
    const trimmed = rawInput.trim();
    if (trimmed.length === 0) return;

    inputHistory.unshift(trimmed);
    if (inputHistory.length > 50) inputHistory.pop();
    historyIndex = -1;

    if (trimmed === "/theme" || trimmed.startsWith("/theme ")) {
      const arg = trimmed.slice("/theme".length).trim().toLowerCase();
      if (arg.length === 0) {
        openThemeModal();
        return;
      }
      if ((TUI_THEME_IDS as ReadonlyArray<string>).includes(arg)) {
        themeId = arg as TuiThemeId;
        showToast(`Theme switched to ${TUI_THEMES[themeId].name}`, "success");
      } else {
        showToast(`Unknown theme '${arg}'. Available: ${TUI_THEME_IDS.join(", ")}`, "error");
      }
      return;
    }

    const slash = parseCodeSlashCommand(trimmed);
    if (slash !== undefined) {
      switch (slash.type) {
        case "help":
          appendSystem(
            "Shortcuts: Ctrl+P palette · Ctrl+O provider/model · Ctrl+B sidebar · Ctrl+N new · Ctrl+C stop · Ctrl+Q quit · Commands: /model, /providers, /delegate, /fanout, /agents, /wait, /threads, /theme, /mode, /diff, /new",
          );
          return;
        case "providers":
          yield* refreshProviders();
          openProvidersModal();
          return;
        case "model": {
          yield* refreshProviders();
          if (slash.query === undefined) {
            openProvidersModal();
            return;
          }
          let resolved = resolveProviderModelSelection(providers, slash.query, {
            preferredProviderId: currentModelSelection.instanceId,
          });
          if ("error" in resolved) {
            const token = (
              slash.query.includes("/")
                ? slash.query.slice(0, slash.query.indexOf("/"))
                : slash.query
            )
              .trim()
              .toLowerCase();
            const disabled = providers.find(
              (p) =>
                p.instanceId.toLowerCase() === token ||
                p.driver.toLowerCase() === token ||
                (p.displayName ?? "").toLowerCase() === token,
            );
            if (disabled !== undefined) {
              yield* enableProvider(disabled);
              resolved = resolveProviderModelSelection(providers, slash.query, {
                preferredProviderId: currentModelSelection.instanceId,
              });
            }
          }
          if ("error" in resolved) {
            showToast(resolved.error, "error");
            return;
          }
          yield* switchModel(
            { instanceId: resolved.providerInstanceId, model: resolved.model },
            `${resolved.providerLabel} (${resolved.providerInstanceId}/${resolved.model})`,
          );
          return;
        }
        case "delegate": {
          yield* refreshProviders();
          let resolved = resolveProviderModelSelection(providers, slash.target);
          if ("error" in resolved) {
            const token = (
              slash.target.includes("/")
                ? slash.target.slice(0, slash.target.indexOf("/"))
                : slash.target
            )
              .trim()
              .toLowerCase();
            const disabled = providers.find(
              (p) => p.instanceId.toLowerCase() === token || p.driver.toLowerCase() === token,
            );
            if (disabled !== undefined) {
              yield* enableProvider(disabled);
              resolved = resolveProviderModelSelection(providers, slash.target);
            }
          }
          if ("error" in resolved) {
            showToast(resolved.error, "error");
            return;
          }
          const workspaceStrategy: OrchestrationV2ThreadLaunchWorkspaceStrategy =
            slash.worktree !== undefined
              ? { type: "worktree", baseRef: GitRefName.make(slash.worktree) }
              : { type: "root" };
          const launched = yield* options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.launchThread]({
            commandId: newCommandId(),
            projectId: options.project.id,
            title: TrimmedNonEmptyString.make(slash.task.slice(0, 72)),
            modelSelection: {
              instanceId: resolved.providerInstanceId,
              model: resolved.model,
            },
            runtimeMode: currentRuntimeMode,
            interactionMode: "default",
            workspaceStrategy,
            initialMessage: { text: slash.task, attachments: [] },
          }).pipe(Effect.result);
          if (Result.isFailure(launched)) {
            showToast(`Delegate failed: ${String(launched.failure)}`, "error");
            return;
          }
          spawnedDelegatedIds.push(launched.success.threadId);
          appendSystem(
            `⚡ Delegated to ${resolved.providerInstanceId}/${resolved.model} (${launched.success.threadId.slice(0, 8)}): ${slash.task}`,
          );
          yield* refreshAgents();
          return;
        }
        case "fanout": {
          yield* refreshProviders();
          const targets: Array<{
            providerInstanceId: ModelSelection["instanceId"];
            model: string;
          }> = [];
          for (const t of slash.targets) {
            const resolved = resolveProviderModelSelection(providers, t);
            if ("error" in resolved) {
              showToast(resolved.error, "error");
              return;
            }
            targets.push({
              providerInstanceId: resolved.providerInstanceId,
              model: resolved.model,
            });
          }
          const launchedSummary: Array<string> = [];
          for (const t of targets) {
            const workspaceStrategy: OrchestrationV2ThreadLaunchWorkspaceStrategy =
              slash.worktree !== undefined
                ? { type: "worktree", baseRef: GitRefName.make(slash.worktree) }
                : { type: "root" };
            const launched = yield* options.connection.rpc[
              ORCHESTRATION_V2_WS_METHODS.launchThread
            ]({
              commandId: newCommandId(),
              projectId: options.project.id,
              title: TrimmedNonEmptyString.make(
                `[${t.providerInstanceId}] ${slash.task.slice(0, 56)}`,
              ),
              modelSelection: { instanceId: t.providerInstanceId, model: t.model },
              runtimeMode: currentRuntimeMode,
              interactionMode: "default",
              workspaceStrategy,
              initialMessage: { text: slash.task, attachments: [] },
            }).pipe(Effect.result);
            if (Result.isSuccess(launched)) {
              spawnedDelegatedIds.push(launched.success.threadId);
              launchedSummary.push(
                `${t.providerInstanceId}/${t.model} (${launched.success.threadId.slice(0, 8)})`,
              );
            }
          }
          appendSystem(`⚡ Fan-out launched: ${launchedSummary.join(", ")}`);
          yield* refreshAgents();
          return;
        }
        case "agents":
          yield* openAgentsModal();
          return;
        case "wait": {
          yield* refreshAgents();
          const children = agents.filter((a) => a.threadId !== rootThreadId);
          if (children.length === 0) {
            showToast("No delegated agents in this session.", "info");
            return;
          }
          for (const child of children) {
            const proj = yield* options.connection.rpc[
              ORCHESTRATION_V2_WS_METHODS.getThreadProjection
            ]({ threadId: child.threadId as ThreadId }).pipe(Effect.option);
            const reply = Option.isSome(proj)
              ? proj.value.messages.filter((m) => m.role === "assistant").slice(-1)[0]
              : undefined;
            const nowMs = yield* Clock.currentTimeMillis;
            entries.push({
              id: `wait:${child.threadId}:${nowMs}`,
              kind: "assistant",
              header: `⚡ ${child.provider}/${child.model} [${child.status}]`,
              text: reply?.text.trim() || "(still running or no reply yet)",
            });
          }
          scrollOffset = 0;
          render();
          return;
        }
        case "switch": {
          yield* refreshAgents();
          const idx = Number.parseInt(slash.target, 10);
          const found =
            slash.target.toLowerCase() === "parent"
              ? agents[0]
              : Number.isFinite(idx)
                ? agents[idx]
                : agents.find(
                    (a) => a.threadId === slash.target || a.threadId.startsWith(slash.target),
                  );
          if (!found) {
            showToast(`No agent matches '${slash.target}'.`, "error");
            return;
          }
          activeThreadId = found.threadId as ThreadId;
          yield* attachThreadSubscription(activeThreadId);
          yield* refreshAgents();
          showToast(`Focused ${found.provider}/${found.model}`, "success");
          return;
        }
        case "threads":
          yield* openThreadsModal();
          return;
        case "resume": {
          const targetId = ThreadId.make(slash.target);
          activeThreadId = targetId;
          rootThreadId = targetId;
          yield* attachThreadSubscription(targetId);
          yield* refreshAgents();
          return;
        }
        case "new":
          yield* createNewThread(slash.title);
          return;
        case "mode":
          if (slash.mode === undefined) {
            openModeModal();
            return;
          }
          yield* options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
            type: "thread.runtime-mode.set",
            commandId: newCommandId(),
            threadId: activeThreadId,
            runtimeMode: slash.mode,
          }).pipe(Effect.ignore);
          currentRuntimeMode = slash.mode;
          showToast(`Permission mode: ${slash.mode}`, "success");
          return;
        case "diff":
          yield* refreshGitFiles().pipe(Effect.provide(ProcessRunner.layer));
          if (modifiedFiles.length === 0) {
            appendSystem("Working tree is clean.");
          } else {
            appendSystem(
              `Changed files (${modifiedFiles.length}): ${modifiedFiles.map((f) => `${f.code.trim()} ${f.path}`).join(", ")}`,
            );
          }
          return;
        case "clear":
          entries = [];
          scrollOffset = 0;
          screen.invalidate();
          render();
          return;
        case "stop":
          yield* options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
            type: "thread.stop",
            commandId: newCommandId(),
            threadId: activeThreadId,
            stopDelegatedTasks: true,
          }).pipe(Effect.ignore);
          showToast("Stop requested.", "warning");
          return;
        case "status":
          appendSystem(
            `Server: ${options.connection.origin} · Project: ${options.project.title} · Thread: ${activeThreadId} · Model: ${currentModelSelection.instanceId}/${currentModelSelection.model} · Mode: ${currentRuntimeMode}`,
          );
          return;
        case "exit":
          yield* Deferred.succeed(exitDeferred, undefined);
          return;
        case "error":
          showToast(slash.message, "error");
          return;
        case "unknown":
          showToast(`Unknown command '/${slash.name}'. Press Ctrl+P or type /help.`, "error");
          return;
      }
    }

    yield* dispatchMessage(trimmed);
  });

  const handleModalSelection = Effect.fn("cli.code.tui.handleModalSelection")(function* (
    currentModal: Extract<TuiModalState, { kind: "list" }>,
    item: TuiModalItem,
  ) {
    modal = undefined;
    render();
    switch (currentModal.modalId) {
      case "palette": {
        const action = String(item.value);
        if (action === "models") {
          yield* refreshProviders();
          openProvidersModal();
        } else if (action === "sidebar") {
          sidebarOpen = !sidebarOpen;
          render();
        } else if (action === "agents") {
          yield* openAgentsModal();
        } else if (action === "threads") {
          yield* openThreadsModal();
        } else if (action === "new") {
          yield* createNewThread();
        } else if (action === "theme") {
          openThemeModal();
        } else if (action === "mode") {
          openModeModal();
        } else if (action === "diff") {
          yield* refreshGitFiles().pipe(Effect.provide(ProcessRunner.layer));
          showToast(
            modifiedFiles.length === 0
              ? "Working tree clean."
              : `${modifiedFiles.length} modified file(s) shown in sidebar.`,
            "info",
          );
        } else if (action === "stop") {
          yield* options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
            type: "thread.stop",
            commandId: newCommandId(),
            threadId: activeThreadId,
            stopDelegatedTasks: true,
          }).pipe(Effect.ignore);
          showToast("Stop requested.", "warning");
        } else if (action === "quit") {
          yield* Deferred.succeed(exitDeferred, undefined);
        }
        break;
      }
      case "providers": {
        let provider = item.value as ServerProvider;
        if (!provider.enabled || provider.status === "disabled" || provider.models.length === 0) {
          provider = yield* enableProvider(provider);
        }
        if (provider.models.length === 0) {
          const detail = provider.message ? ` ${provider.message}` : "";
          showToast(
            `${provider.displayName ?? provider.instanceId} has 0 models (${provider.status}).${detail}`,
            "warning",
          );
          openProvidersModal();
          return;
        }
        openModelsModal(provider);
        break;
      }
      case "models": {
        const picked = item.value as { provider: ServerProvider; slug: string; name: string };
        yield* switchModel(
          { instanceId: picked.provider.instanceId, model: picked.slug },
          `${picked.provider.displayName ?? picked.provider.instanceId} (${picked.provider.instanceId}/${picked.slug})`,
        );
        break;
      }
      case "themes": {
        themeId = item.value as TuiThemeId;
        screen.invalidate();
        showToast(`Theme: ${TUI_THEMES[themeId].name}`, "success");
        break;
      }
      case "modes": {
        const nextMode = item.value as RuntimeMode;
        yield* options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
          type: "thread.runtime-mode.set",
          commandId: newCommandId(),
          threadId: activeThreadId,
          runtimeMode: nextMode,
        }).pipe(Effect.ignore);
        currentRuntimeMode = nextMode;
        showToast(`Permission mode: ${nextMode}`, "success");
        break;
      }
      case "agents":
      case "threads": {
        const targetId = item.value as ThreadId;
        activeThreadId = targetId;
        if (currentModal.modalId === "threads") {
          rootThreadId = targetId;
        }
        yield* attachThreadSubscription(targetId);
        yield* refreshAgents();
        showToast(`Switched to ${targetId.slice(0, 8)}`, "success");
        break;
      }
    }
  });

  const handleKeyEvent = (event: Extract<TuiInputEvent, { kind: "key" }>) => {
    const str = event.str;
    const isCtrl = event.ctrl === true;
    const keyName = event.name === "char" ? (event.str ?? "") : event.name;

    // 1. Modal keyboard handling
    if (modal !== undefined) {
      const currentModal = modal;
      if (keyName === "escape" || (isCtrl && keyName === "c")) {
        modal = undefined;
        render();
        return;
      }
      if (currentModal.kind === "list") {
        const filtered = filterModalItems(currentModal.items, currentModal.query);
        if (keyName === "up" || (isCtrl && keyName === "p")) {
          if (filtered.length > 0) {
            modal = {
              ...currentModal,
              cursor: (currentModal.cursor - 1 + filtered.length) % filtered.length,
            };
            render();
          }
          return;
        }
        if (keyName === "down" || (isCtrl && keyName === "n")) {
          if (filtered.length > 0) {
            modal = { ...currentModal, cursor: (currentModal.cursor + 1) % filtered.length };
            render();
          }
          return;
        }
        if (keyName === "left" && currentModal.allowBack && currentModal.query.length === 0) {
          openProvidersModal();
          return;
        }
        if (keyName === "return") {
          const picked = filtered[Math.max(0, Math.min(currentModal.cursor, filtered.length - 1))];
          if (picked !== undefined) {
            void runEffect(handleModalSelection(currentModal, picked).pipe(Effect.ignore));
          }
          return;
        }
        if (keyName === "backspace") {
          if (currentModal.query.length > 0) {
            modal = { ...currentModal, query: currentModal.query.slice(0, -1), cursor: 0 };
            render();
          } else if (currentModal.allowBack) {
            openProvidersModal();
          }
          return;
        }
        if (event.name === "char" && str && !isCtrl) {
          modal = { ...currentModal, query: `${currentModal.query}${str}`, cursor: 0 };
          render();
        }
        return;
      }

      if (currentModal.kind === "approval") {
        const decisions: ReadonlyArray<ProviderApprovalDecision> = [
          "accept",
          "acceptForSession",
          "decline",
          "cancel",
        ];
        const respond = (decision: ProviderApprovalDecision) => {
          modal = undefined;
          render();
          void runEffect(
            options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
              type: "runtime-request.respond",
              commandId: newCommandId(),
              threadId: activeThreadId,
              requestId: currentModal.requestId as OrchestrationV2RuntimeRequest["id"],
              decision,
            }).pipe(Effect.ignore),
          );
        };
        if (keyName === "up") {
          modal = { ...currentModal, selectedIndex: (currentModal.selectedIndex + 3) % 4 };
          render();
          return;
        }
        if (keyName === "down") {
          modal = { ...currentModal, selectedIndex: (currentModal.selectedIndex + 1) % 4 };
          render();
          return;
        }
        if (keyName === "return") {
          respond(decisions[currentModal.selectedIndex] ?? "accept");
          return;
        }
        const lower = (str ?? "").toLowerCase();
        if (lower === "a" || lower === "y") respond("accept");
        else if (lower === "s") respond("acceptForSession");
        else if (lower === "d" || lower === "n") respond("decline");
        else if (lower === "c") respond("cancel");
        return;
      }

      // Question modal
      if (currentModal.kind === "question") {
        if (currentModal.options.length > 0) {
          if (keyName === "up") {
            modal = {
              ...currentModal,
              selectedIndex:
                (currentModal.selectedIndex - 1 + currentModal.options.length) %
                currentModal.options.length,
            };
            render();
            return;
          }
          if (keyName === "down") {
            modal = {
              ...currentModal,
              selectedIndex: (currentModal.selectedIndex + 1) % currentModal.options.length,
            };
            render();
            return;
          }
          if (keyName === "return") {
            const chosen = currentModal.options[currentModal.selectedIndex]?.label ?? "";
            modal = undefined;
            render();
            void runEffect(
              options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
                type: "runtime-request.respond",
                commandId: newCommandId(),
                threadId: activeThreadId,
                requestId: currentModal.requestId as OrchestrationV2RuntimeRequest["id"],
                answers: { answer: chosen },
              }).pipe(Effect.ignore),
            );
          }
          return;
        }
        if (keyName === "return") {
          const answer = currentModal.customInput.trim();
          modal = undefined;
          render();
          void runEffect(
            options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
              type: "runtime-request.respond",
              commandId: newCommandId(),
              threadId: activeThreadId,
              requestId: currentModal.requestId as OrchestrationV2RuntimeRequest["id"],
              answers: { answer },
            }).pipe(Effect.ignore),
          );
          return;
        }
        if (keyName === "backspace") {
          modal = { ...currentModal, customInput: currentModal.customInput.slice(0, -1) };
          render();
          return;
        }
        if (event.name === "char" && str && !isCtrl) {
          modal = { ...currentModal, customInput: `${currentModal.customInput}${str}` };
          render();
        }
        return;
      }
    }

    // 2. Global TUI shortcuts
    if (isCtrl && keyName === "p") {
      openCommandPalette();
      return;
    }
    if ((isCtrl && keyName === "o") || keyName === "f2") {
      void runEffect(
        refreshProviders().pipe(
          Effect.tap(() => Effect.sync(openProvidersModal)),
          Effect.ignore,
        ),
      );
      return;
    }
    if (isCtrl && keyName === "b") {
      sidebarOpen = !sidebarOpen;
      render();
      return;
    }
    if (isCtrl && keyName === "n") {
      void runEffect(createNewThread().pipe(Effect.ignore));
      return;
    }
    if (isCtrl && keyName === "q") {
      void runEffect(Deferred.succeed(exitDeferred, undefined).pipe(Effect.ignore));
      return;
    }
    if (isCtrl && keyName === "c") {
      if (running) {
        void runEffect(
          options.connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
            type: "thread.stop",
            commandId: newCommandId(),
            threadId: activeThreadId,
            stopDelegatedTasks: true,
          }).pipe(Effect.ignore),
        );
        showToast("Stopping agent…", "warning");
      } else if (inputText.length > 0) {
        inputText = "";
        inputCursor = 0;
        render();
      } else {
        void runEffect(Deferred.succeed(exitDeferred, undefined).pipe(Effect.ignore));
      }
      return;
    }
    if (keyName === "pageup") {
      scrollOffset = Math.min(maxScroll, scrollOffset + 8);
      render();
      return;
    }
    if (keyName === "pagedown") {
      scrollOffset = Math.max(0, scrollOffset - 8);
      render();
      return;
    }

    // 3. Composer editing
    if (keyName === "tab") {
      const suggestions = computeSlashSuggestions();
      const first = suggestions[0];
      if (first !== undefined) {
        inputText = `${first.command} `;
        inputCursor = inputText.length;
        render();
      }
      return;
    }
    if (keyName === "return" && !event.shift) {
      const text = inputText;
      inputText = "";
      inputCursor = 0;
      render();
      void runEffect(handleSubmit(text).pipe(Effect.ignore));
      return;
    }
    if ((keyName === "return" && event.shift) || (isCtrl && keyName === "j")) {
      inputText = `${inputText.slice(0, inputCursor)}\n${inputText.slice(inputCursor)}`;
      inputCursor += 1;
      render();
      return;
    }
    if ((keyName === "backspace" && event.alt) || (isCtrl && keyName === "w")) {
      if (inputCursor > 0) {
        const before = inputText.slice(0, inputCursor);
        const trimmed = before.replace(/\s+$/, "");
        const wordStart = Math.max(0, trimmed.search(/\S+$/));
        inputText = `${before.slice(0, wordStart)}${inputText.slice(inputCursor)}`;
        inputCursor = wordStart;
        render();
      }
      return;
    }
    if (keyName === "backspace") {
      if (inputCursor > 0) {
        inputText = `${inputText.slice(0, inputCursor - 1)}${inputText.slice(inputCursor)}`;
        inputCursor -= 1;
        render();
      }
      return;
    }
    if (keyName === "delete") {
      if (inputCursor < inputText.length) {
        inputText = `${inputText.slice(0, inputCursor)}${inputText.slice(inputCursor + 1)}`;
        render();
      }
      return;
    }
    if (keyName === "left" && event.alt) {
      const before = inputText.slice(0, inputCursor).replace(/\s+$/, "");
      const idx = before.search(/\S+$/);
      inputCursor = idx >= 0 ? idx : 0;
      render();
      return;
    }
    if (keyName === "right" && event.alt) {
      const after = inputText.slice(inputCursor);
      const match = /^\s*\S+/.exec(after);
      inputCursor = match !== null ? inputCursor + match[0].length : inputText.length;
      render();
      return;
    }
    if (keyName === "left") {
      inputCursor = Math.max(0, inputCursor - 1);
      render();
      return;
    }
    if (keyName === "right") {
      inputCursor = Math.min(inputText.length, inputCursor + 1);
      render();
      return;
    }
    if (keyName === "home" || (isCtrl && keyName === "a")) {
      inputCursor = 0;
      render();
      return;
    }
    if (keyName === "end" || (isCtrl && keyName === "e")) {
      inputCursor = inputText.length;
      render();
      return;
    }
    if (isCtrl && keyName === "u") {
      inputText = inputText.slice(inputCursor);
      inputCursor = 0;
      render();
      return;
    }
    if (isCtrl && keyName === "k") {
      inputText = inputText.slice(0, inputCursor);
      render();
      return;
    }
    if (keyName === "up" && !inputText.includes("\n")) {
      if (inputHistory.length > 0 && historyIndex < inputHistory.length - 1) {
        historyIndex += 1;
        inputText = inputHistory[historyIndex] ?? "";
        inputCursor = inputText.length;
        render();
      }
      return;
    }
    if (keyName === "down" && !inputText.includes("\n")) {
      if (historyIndex > 0) {
        historyIndex -= 1;
        inputText = inputHistory[historyIndex] ?? "";
        inputCursor = inputText.length;
        render();
      } else if (historyIndex === 0) {
        historyIndex = -1;
        inputText = "";
        inputCursor = 0;
        render();
      }
      return;
    }
    if (event.name === "char" && str && !isCtrl) {
      inputText = `${inputText.slice(0, inputCursor)}${str}${inputText.slice(inputCursor)}`;
      inputCursor += str.length;
      render();
    }
  };

  // Parse all raw stdin bytes directly (handling SGR mouse, bracketed paste & ANSI sequences atomically).
  const onRawData = (chunk: Buffer) => {
    const events = parseTerminalInput(chunk.toString("utf8"));
    for (const ev of events) {
      if (ev.kind === "paste") {
        if (modal?.kind === "list") {
          const singleLine = ev.text.replaceAll(/\s+/g, " ");
          modal = { ...modal, query: `${modal.query}${singleLine}`, cursor: 0 };
          render();
        } else if (modal?.kind === "question" && modal.options.length === 0) {
          const singleLine = ev.text.replaceAll(/\s+/g, " ");
          modal = { ...modal, customInput: `${modal.customInput}${singleLine}` };
          render();
        } else if (modal === undefined) {
          inputText = `${inputText.slice(0, inputCursor)}${ev.text}${inputText.slice(inputCursor)}`;
          inputCursor += ev.text.length;
          render();
        }
        continue;
      }
      if (ev.kind === "mouse") {
        if (modal?.kind === "list") {
          const filtered = filterModalItems(modal.items, modal.query);
          if (filtered.length > 0) {
            if (ev.button === 64) {
              modal = { ...modal, cursor: (modal.cursor - 1 + filtered.length) % filtered.length };
              render();
            } else if (ev.button === 65) {
              modal = { ...modal, cursor: (modal.cursor + 1) % filtered.length };
              render();
            }
          }
          continue;
        }
        if (ev.button === 64) {
          scrollOffset = Math.min(maxScroll, scrollOffset + 3);
          render();
        } else if (ev.button === 65) {
          scrollOffset = Math.max(0, scrollOffset - 3);
          render();
        }
        continue;
      }
      handleKeyEvent(ev);
    }
  };

  const onResize = () => {
    screen.invalidate();
    render();
  };

  const wasRaw = input.isRaw;
  if (typeof input.setRawMode === "function") {
    input.setRawMode(true);
  }
  input.resume();
  screen.enter();

  input.on("data", onRawData);
  output.on("resize", onResize);

  const spinnerFiber = yield* Effect.sync(() => {
    if (running) {
      spinnerIdx = (spinnerIdx + 1) % SPINNER_FRAMES.length;
      render();
    }
  }).pipe(Effect.repeat(Schedule.spaced(Duration.millis(85))), Effect.forkScoped);

  yield* Effect.gen(function* () {
    yield* attachThreadSubscription(activeThreadId);
    yield* Effect.all([
      refreshGitFiles().pipe(Effect.provide(ProcessRunner.layer)),
      refreshAgents(),
    ]).pipe(Effect.ignore);
    render();

    if (options.initialPrompt !== undefined && options.initialPrompt.trim().length > 0) {
      yield* dispatchMessage(options.initialPrompt.trim());
    }

    yield* Deferred.await(exitDeferred);
  }).pipe(
    Effect.ensuring(
      Effect.gen(function* () {
        yield* Fiber.interrupt(spinnerFiber);
        if (toastTimer !== undefined) clearTimeout(toastTimer);
        input.off("data", onRawData);
        output.off("resize", onResize);
        if (typeof input.setRawMode === "function") {
          input.setRawMode(Boolean(wasRaw));
        }
        screen.leave();
        if (activeSubFiber !== undefined) {
          yield* Fiber.interrupt(activeSubFiber);
        }
      }),
    ),
  );
});
