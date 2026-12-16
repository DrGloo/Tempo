import {
  type ModelSelection,
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2ThreadStreamItem,
  type ProjectId,
  type RuntimeMode,
  type ServerProvider,
  type ThreadId,
} from "@drgloo/contracts";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schedule from "effect/Schedule";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ProcessRunner from "../../processRunner.ts";
import type { CodeServerConnection } from "../codeClient.ts";
import { parseCodeSlashCommand, type CodeSlashCommand } from "../codeFormatting.ts";
import {
  createThread,
  enableProvider,
  fetchAgents,
  fetchProviders,
  followProviders,
  listProjects,
  followThread,
  listThreads,
  matchAgentTarget,
  needsEnable,
  readGitStatus,
  resolveResumeTarget,
  resolveWithAutoEnable,
  respondToRequest,
  sendMessage,
  setRuntimeMode,
  stopThread,
  switchModel,
  threadStateFromProjection,
  threadStateFromThread,
  CodeCliError,
  detectGitBranch,
  type CodeProject,
  type CodeThreadState,
  type FrameSignal,
  type ListedThread,
} from "../codeSession.ts";
import {
  composerFrom,
  editComposer,
  emptyComposer,
  insertText,
  moveComposerRow,
} from "./composer.ts";
import { createDelegation } from "./delegation.ts";
import { createTerminalInputParser, type TuiInputEvent } from "./inputParser.ts";
import {
  filterModalItems,
  renderTuiFrame,
  sidebarColumns,
  type TuiModalItem,
  type TuiModalState,
  type TuiRenderState,
  type TuiSidebarAgent,
  type TuiSidebarFile,
} from "./layout.ts";
import {
  agentsModal,
  allModelsModal,
  projectsModal,
  modelsModal,
  modesModal,
  paletteModal,
  providersModal,
  themesModal,
  threadsModal,
  type ListModal,
  type PaletteAction,
  type PickedModel,
} from "./modals.ts";
import {
  approvalKey,
  questionDraft,
  questionKey,
  questionModal,
  REQUEST_ARM_DELAY_MS,
} from "./requests.ts";
import { AlternateScreen, adjacentCursor, createFrameScheduler } from "./screen.ts";
import { TUI_THEME_IDS, TUI_THEMES, type TuiThemeId } from "./themes.ts";
import { createThreadView } from "./threadView.ts";

type KeyEvent = Extract<TuiInputEvent, { kind: "key" }>;
type ToastTone = "info" | "success" | "warning" | "error";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;
const ESCAPE_FLUSH_MS = 50;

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
    { command: "/wait", description: "Wait for delegated agents (Esc stops waiting)" },
    { command: "/pending", description: "Reopen a pending approval or question" },
    { command: "/threads", description: "Resume any session: /threads [title]" },
    { command: "/projects", description: "New session in another project" },
    { command: "/theme", description: "Switch TUI color theme" },
    { command: "/mode", description: "Switch permission mode" },
    { command: "/diff", description: "Refresh workspace git diff summary" },
    { command: "/new", description: "Start a fresh session (Ctrl+N)" },
    { command: "/clear", description: "Clear transcript view" },
    { command: "/stop", description: "Stop the running agent (Ctrl+C)" },
    { command: "/help", description: "Show commands & shortcuts" },
    { command: "/status", description: "Inspect this session and its connection" },
    { command: "/resume", description: "Resume a session by index or ID" },
    { command: "/exit", description: "Quit Scout (Ctrl+Q)" },
  ];

export interface RunTuiAppOptions {
  readonly connection: CodeServerConnection;
  readonly project: {
    readonly id: ProjectId;
    readonly title: string;
    readonly workspaceRoot: string;
  };
  readonly initialProviders: ReadonlyArray<ServerProvider>;
  readonly initialThread: CodeThreadState;
  readonly initialPrompt?: string | undefined;
  readonly initialTheme?: TuiThemeId | undefined;
}

export const runCodeTui = Effect.fn("cli.code.tui.run")(function* (options: RunTuiAppOptions) {
  const { connection } = options;
  let project = options.project;
  const input = process.stdin;
  const output = process.stdout;
  const screen = new AlternateScreen(output);
  const parser = createTerminalInputParser();
  const exitDeferred = yield* Deferred.make<void>();
  const context = yield* Effect.context<Scope.Scope | ChildProcessSpawner.ChildProcessSpawner>();
  const runPromise = Effect.runPromiseWith(context);
  const clock = yield* Clock.Clock;
  const now = () => clock.currentTimeMillisUnsafe();

  let themeId: TuiThemeId = options.initialTheme ?? "opencode";
  let providers: ReadonlyArray<ServerProvider> = options.initialProviders;
  let thread: CodeThreadState = options.initialThread;
  let rootThreadId: ThreadId = thread.threadId;
  let sidebarOpen = true;

  let scrollOffset = 0;
  let maxScroll = 0;
  let spinnerIndex = 0;
  let sending = false;

  let composer = emptyComposer;
  const inputHistory: Array<string> = [];
  let historyIndex = -1;
  let savedDraft = emptyComposer;
  let slashIndex = 0;
  let slashDismissed = false;
  let pageSize = 1;
  // Thread switches run one at a time, in request order, so a slow one cannot overwrite a later one.
  const switching = yield* Semaphore.make(1);
  let refreshingAgents = false;
  let agentsStale = false;

  const setComposer = (next: typeof composer) => {
    if (next.text !== composer.text) {
      slashIndex = 0;
      slashDismissed = false;
    }
    composer = next;
  };

  let listModal: ListModal | undefined;
  let modal: TuiModalState | undefined;
  let toast: TuiRenderState["toast"] | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let escapeTimer: ReturnType<typeof setTimeout> | undefined;

  let delegatedIds: Array<ThreadId> = [];
  let listedThreads: ReadonlyArray<ListedThread> = [];
  let agents: Array<TuiSidebarAgent> = [];
  let modifiedFiles: Array<TuiSidebarFile> = [];

  // State of the followed thread.
  const view = createThreadView(now);
  let subscription: Fiber.Fiber<void, unknown> | undefined;
  let subscriptionLost = false;
  let shownRequest: { id: string; since: number; selectedIndex: number } | undefined;

  const isRunning = () => sending || view.hasActiveRun();
  const modelLabel = () => `${thread.modelSelection.instanceId}/${thread.modelSelection.model}`;
  const workspaceDirectory = () => thread.worktreePath ?? project.workspaceRoot;

  /** The visible modal: a list the user opened, else the oldest pending request. */
  const deriveModal = (): TuiModalState | undefined => {
    if (listModal !== undefined) {
      shownRequest = undefined;
      return listModal;
    }
    const request = view.request();
    if (request === undefined) {
      shownRequest = undefined;
      return undefined;
    }
    if (shownRequest?.id !== request.id) {
      shownRequest = { id: request.id, since: now(), selectedIndex: -1 };
    }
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
      selectedIndex: shownRequest.selectedIndex,
    };
  };

  const slashSuggestions = () => {
    const { text } = composer;
    if (slashDismissed || !text.startsWith("/") || /\s/.test(text)) return [];
    const prefix = text.toLowerCase();
    const matches = SLASH_SUGGESTIONS.filter((entry) => entry.command.startsWith(prefix));
    const exact = matches.find((entry) => entry.command === prefix);
    return exact ? [exact] : matches;
  };

  const draw = () => {
    modal = deriveModal();
    const result = renderTuiFrame({
      rows: output.rows || 24,
      cols: output.columns || 80,
      theme: TUI_THEMES[themeId],
      projectTitle: project.title,
      workspaceRoot: workspaceDirectory(),
      branch: thread.branch,
      serverOrigin: connection.origin,
      autoStarted: connection.autoStarted,
      threadId: thread.threadId,
      threadTitle: thread.title,
      provider: thread.modelSelection.instanceId,
      model: thread.modelSelection.model,
      runtimeMode: thread.runtimeMode,
      providerCount: providers.length,
      readyProviderCount: providers.filter(
        (provider) => provider.enabled && provider.status === "ready" && provider.models.length > 0,
      ).length,
      sidebarOpen,
      entries: view.entries,
      scrollOffset,
      previousMaxScroll: maxScroll,
      slashIndex,
      running: isRunning(),
      spinnerFrame: SPINNER_FRAMES[spinnerIndex] ?? "⠋",
      statusLabel: isRunning() ? view.runningLabel() : view.statusLabel,
      inputText: composer.text,
      inputCursor: composer.cursor,
      slashSuggestions: slashSuggestions(),
      agents,
      modifiedFiles,
      modal,
      toast,
    });
    maxScroll = result.maxScroll;
    scrollOffset = result.offset;
    pageSize = result.pageSize;
    screen.render(result.frame);
  };

  const frames = createFrameScheduler(draw, output);

  // Key handlers read `modal` at once; only the drawing is deferred.
  const render = () => {
    modal = deriveModal();
    frames.request();
  };

  const showToast = (text: string, tone: ToastTone = "info") => {
    toast = { text, tone };
    if (toastTimer !== undefined) clearTimeout(toastTimer);
    // @effect-diagnostics-next-line globalTimers:off -- Toast auto-dismiss timer cleared on teardown.
    toastTimer = setTimeout(() => {
      toast = undefined;
      render();
    }, 3500);
    render();
  };

  const appendEntry = (kind: "system" | "error", text: string) => {
    view.append(kind, text);
    scrollOffset = 0;
    render();
  };

  /** Runs an action started by a key press and shows its failure. */
  const runTask = <A, E extends { readonly message: string }>(
    task: Effect.Effect<A, E, Scope.Scope | ChildProcessSpawner.ChildProcessSpawner>,
  ) => {
    void runPromise(
      task.pipe(
        Effect.catch((error) => Effect.sync(() => appendEntry("error", error.message))),
        Effect.asVoid,
      ),
    ).catch((error: unknown) => appendEntry("error", String(error)));
  };

  const requestExit = () => runTask(Deferred.succeed(exitDeferred, undefined));

  const refreshGitFiles = Effect.fn("cli.code.tui.refreshGitFiles")(function* () {
    const files = yield* readGitStatus(workspaceDirectory()).pipe(
      Effect.provide(ProcessRunner.layer),
    );
    modifiedFiles = files ?? [];
    render();
    return files;
  });

  const refreshAgents = Effect.fn("cli.code.tui.refreshAgents")(function* () {
    const listed = yield* fetchAgents(connection, rootThreadId, delegatedIds);
    agents = listed.map((agent, index) => ({
      index,
      threadId: agent.threadId,
      provider: agent.provider,
      model: agent.model,
      status: agent.status,
      title: agent.title,
      active: agent.threadId === thread.threadId,
    }));
    render();
    return listed;
  });

  /** Streamed events can ask many times a second; one request runs and at most one follows. */
  const refreshAgentsSoon = () => {
    agentsStale = true;
    if (refreshingAgents) return;
    refreshingAgents = true;
    runTask(
      Effect.gen(function* () {
        while (agentsStale) {
          agentsStale = false;
          yield* refreshAgents();
        }
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            refreshingAgents = false;
          }),
        ),
      ),
    );
  };

  const refreshProviders = Effect.fn("cli.code.tui.refreshProviders")(function* () {
    providers = yield* fetchProviders(connection);
    render();
  });

  const onEnabling = (label: string) => showToast(`Enabling ${label} and loading models…`);

  const applyFrame = (frame: OrchestrationV2ThreadStreamItem): FrameSignal => {
    if (frame.kind === "snapshot") {
      thread = threadStateFromProjection(frame.projection, thread.branch);
      scrollOffset = 0;
    }
    // Keeps up with renames and model or mode changes made from desktop, web or mobile.
    if (frame.kind === "event") {
      const { event } = frame;
      switch (event.type) {
        case "thread.metadata-updated":
        case "thread.model-selection-updated":
        case "thread.model-routing-updated":
        case "thread.provider-switched":
        case "thread.runtime-mode-updated":
          thread = threadStateFromThread(event.payload, thread.branch);
          render();
      }
    }
    const outcome = view.apply(frame, modelLabel());
    if (outcome.finishedRun) runTask(refreshGitFiles());
    if (outcome.finishedRun || outcome.agentsChanged) refreshAgentsSoon();
    if (outcome.changed) render();
    return outcome.signal;
  };

  const reportLostSubscription = (reason: string) => {
    subscriptionLost = true;
    sending = false;
    view.resetLive();
    view.statusLabel = "Disconnected";
    appendEntry("error", `Lost the live connection to this thread. ${reason}`);
  };

  /**
   * Follows a thread. With `adopt`, the current thread stays until the new one's snapshot arrives,
   * so a bad id changes nothing and switching downloads the transcript once.
   */
  const attachThread = Effect.fn("cli.code.tui.attachThread")(function* (
    threadId: ThreadId,
    adopt?: (projection: OrchestrationV2ThreadProjection) => void,
  ) {
    const ready = yield* Deferred.make<void, CodeCliError>();
    let live = adopt === undefined;
    const lost = (reason: string) => {
      if (!live) {
        return Deferred.fail(
          ready,
          new CodeCliError({ detail: `Could not load thread ${threadId}.` }),
        );
      }
      return Effect.sync(() => {
        if (thread.threadId === threadId) reportLostSubscription(reason);
      });
    };
    if (adopt === undefined) {
      if (subscription !== undefined) yield* Fiber.interrupt(subscription);
      subscriptionLost = false;
      sending = false;
      view.resetLive();
    }
    const fiber = yield* followThread(connection, threadId, (frame) =>
      Effect.gen(function* () {
        if (!live) {
          if (frame.kind !== "snapshot") return "continue" as const;
          live = true;
          adopt!(frame.projection);
          yield* Deferred.succeed(ready, undefined);
        }
        return thread.threadId === threadId ? applyFrame(frame) : ("continue" as const);
      }),
    ).pipe(
      Effect.matchCauseEffect({
        onSuccess: () => lost("The server closed the stream."),
        onFailure: (cause) =>
          Cause.hasInterruptsOnly(cause) ? Effect.void : lost(String(Cause.squash(cause))),
      }),
      Effect.forkScoped,
    );
    if (adopt === undefined) {
      subscription = fiber;
      return;
    }
    yield* Deferred.await(ready);
    if (subscription !== undefined) yield* Fiber.interrupt(subscription);
    subscription = fiber;
  });

  /** The project and branch of a thread that may live outside the current project. */
  const enterProject = Effect.fn("cli.code.tui.enterProject")(function* (next: CodeProject) {
    project = next;
    const branch = yield* detectGitBranch(next.workspaceRoot).pipe(
      Effect.provide(ProcessRunner.layer),
    );
    thread = { ...thread, branch: thread.branch ?? branch };
  });

  const switchToThread = Effect.fn("cli.code.tui.focusThread")(function* (
    threadId: ThreadId,
    asRoot: boolean,
  ) {
    let projectId = project.id;
    yield* attachThread(threadId, (projection) => {
      projectId = projection.thread.projectId;
      thread = threadStateFromProjection(
        projection,
        projectId === project.id ? thread.branch : null,
      );
      if (asRoot) {
        rootThreadId = thread.threadId;
        delegatedIds = [];
      }
      subscriptionLost = false;
      sending = false;
      view.resetLive();
    });
    if (projectId !== project.id) {
      const found = (yield* listProjects(connection)).find((entry) => entry.id === projectId);
      if (found !== undefined) yield* enterProject(found);
    }
    showToast(`Switched to ${thread.title}`, "success");
    yield* Effect.all([refreshGitFiles(), refreshAgents()], { concurrency: "unbounded" });
  });

  const createSession = Effect.fn("cli.code.tui.startNewThread")(function* (
    title?: string,
    target?: CodeProject,
  ) {
    const next = target ?? project;
    const threadTitle = title ?? "New thread";
    const threadId = yield* createThread(connection, {
      projectId: next.id,
      title: threadTitle,
      modelSelection: thread.modelSelection,
      runtimeMode: thread.runtimeMode,
    });
    const changedProject = next.id !== project.id;
    thread = {
      ...thread,
      threadId,
      title: threadTitle,
      worktreePath: null,
      ...(changedProject ? { branch: null } : {}),
    };
    rootThreadId = threadId;
    delegatedIds = [];
    view.setEntries([]);
    if (changedProject) yield* enterProject(next);
    yield* attachThread(threadId);
    showToast(`Started new session in ${next.title}`, "success");
    yield* Effect.all([refreshGitFiles(), refreshAgents()], { concurrency: "unbounded" });
  });

  const focusThread = (...args: Parameters<typeof switchToThread>) =>
    switching.withPermits(1)(switchToThread(...args));
  const startNewThread = (...args: Parameters<typeof createSession>) =>
    switching.withPermits(1)(createSession(...args));

  const dispatchPrompt = Effect.fn("cli.code.tui.dispatchPrompt")(function* (text: string) {
    if (subscriptionLost) {
      yield* switching.withPermits(1)(Effect.suspend(() => attachThread(thread.threadId)));
    }
    sending = true;
    view.startRun();
    scrollOffset = 0;
    render();
    yield* sendMessage(connection, thread.threadId, text).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          sending = false;
          render();
        }),
      ),
    );
  });

  const stopAgent = Effect.fn("cli.code.tui.stopAgent")(function* () {
    showToast("Stopping agent…", "warning");
    yield* stopThread(connection, thread.threadId);
  });

  const applyModel = Effect.fn("cli.code.tui.applyModel")(function* (
    next: ModelSelection,
    providerLabel: string,
  ) {
    yield* switchModel(connection, thread.threadId, next);
    thread = { ...thread, modelSelection: next };
    showToast(`Switched to ${providerLabel} (${next.instanceId}/${next.model})`, "success");
    yield* refreshAgents();
  });

  const applyMode = Effect.fn("cli.code.tui.applyMode")(function* (mode: RuntimeMode) {
    yield* setRuntimeMode(connection, thread.threadId, mode);
    thread = { ...thread, runtimeMode: mode };
    showToast(`Permission mode: ${mode}`, "success");
  });

  const openList = (next: ListModal) => {
    listModal = next;
    render();
  };

  const openProviders = () => openList(providersModal(providers, thread.modelSelection));

  const browseProviders = Effect.fn("cli.code.tui.browseProviders")(function* () {
    yield* refreshProviders();
    openProviders();
  });

  const browseModels = Effect.fn("cli.code.tui.browseModels")(function* () {
    yield* refreshProviders();
    openList(allModelsModal(providers, thread.modelSelection));
  });

  const openAgents = Effect.fn("cli.code.tui.openAgents")(function* () {
    yield* refreshAgents();
    openList(agentsModal(agents));
  });

  const openThreads = Effect.fn("cli.code.tui.openThreads")(function* (query?: string) {
    const [threads, projects] = yield* Effect.all(
      [listThreads(connection, { titleContains: query, limit: 100 }), listProjects(connection)],
      { concurrency: "unbounded" },
    );
    // This project's sessions first; `/resume <n>` follows the order shown.
    listedThreads = threads.toSorted(
      (a, b) => Number(b.projectId === project.id) - Number(a.projectId === project.id),
    );
    openList(threadsModal(projects, listedThreads, thread.threadId));
  });

  const openProjects = Effect.fn("cli.code.tui.openProjects")(function* () {
    openList(projectsModal(yield* listProjects(connection), project.id));
  });

  const reopenRequests = () => {
    view.reopenDismissed();
    listModal = undefined;
    if (view.request() === undefined) showToast("Nothing is waiting for an answer.");
    render();
  };

  const showDiff = Effect.fn("cli.code.tui.showDiff")(function* () {
    const files = yield* refreshGitFiles();
    appendEntry(
      "system",
      files === undefined
        ? "Not a git repository."
        : files.length === 0
          ? "Working tree is clean."
          : `Changed files (${files.length}): ${files.map((file) => `${file.code.trim()} ${file.path}`).join(", ")}`,
    );
  });

  const delegation = createDelegation({
    connection,
    projectId: () => project.id,
    view,
    now,
    providers: () => providers,
    setProviders: (next) => {
      providers = next;
    },
    refreshProviders,
    refreshAgents,
    runtimeMode: () => thread.runtimeMode,
    rootThreadId: () => rootThreadId,
    delegatedIds: () => delegatedIds,
    onEnabling,
    showToast,
    appendEntry,
    scrollToEnd: () => {
      scrollOffset = 0;
      render();
    },
  });

  const setTheme = (next: TuiThemeId) => {
    themeId = next;
    screen.invalidate();
    showToast(`Theme: ${TUI_THEMES[themeId].name}`, "success");
  };

  /** Commands this surface handles that the shared slash parser does not know. */
  const handleTuiCommand = (command: string): boolean => {
    if (command === "/projects") {
      runTask(openProjects());
      return true;
    }
    if (command === "/pending") {
      reopenRequests();
      return true;
    }
    if (command !== "/theme" && !command.startsWith("/theme ")) return false;
    const name = command.slice("/theme".length).trim().toLowerCase();
    if (name.length === 0) openList(themesModal(themeId));
    else if ((TUI_THEME_IDS as ReadonlyArray<string>).includes(name)) setTheme(name as TuiThemeId);
    else showToast(`Unknown theme '${name}'. Available: ${TUI_THEME_IDS.join(", ")}`, "error");
    return true;
  };

  const handleSlashCommand = Effect.fn("cli.code.tui.handleSlashCommand")(function* (
    command: CodeSlashCommand,
  ) {
    switch (command.type) {
      case "help":
        appendEntry(
          "system",
          "Ctrl+P palette · Ctrl+O models · Ctrl+B sidebar · Ctrl+N new · Ctrl+Q quit\nCtrl+J newline · ↑↓ edit or recall · Ctrl+C stop or clear\nPgUp/PgDn scroll · Esc latest · / commands · Tab complete",
        );
        return;
      case "providers":
        return yield* browseProviders();
      case "model": {
        if (command.query === undefined) return yield* browseModels();
        yield* refreshProviders();
        const result = yield* resolveWithAutoEnable({
          connection,
          providers,
          query: command.query,
          preferredProviderId: thread.modelSelection.instanceId,
          onEnabling,
        });
        providers = result.providers;
        const { resolved } = result;
        if ("error" in resolved) return showToast(resolved.error, "error");
        return yield* applyModel(
          { instanceId: resolved.providerInstanceId, model: resolved.model },
          resolved.providerLabel,
        );
      }
      case "delegate":
        return yield* delegation.delegate(command);
      case "fanout":
        return yield* delegation.fanOut(command);
      case "agents":
        return yield* openAgents();
      case "wait":
        return yield* delegation.startWait();
      case "switch": {
        yield* refreshAgents();
        const found = matchAgentTarget(
          agents.map((agent) => ({ ...agent, threadId: agent.threadId as ThreadId })),
          command.target,
        );
        if ("error" in found) return showToast(found.error, "error");
        return yield* focusThread(found.match.threadId, false);
      }
      case "threads":
        return yield* openThreads(command.query);
      case "resume": {
        const threadId = yield* resolveResumeTarget(
          connection,
          undefined,
          listedThreads,
          command.target,
        );
        return yield* focusThread(threadId, true);
      }
      case "new":
        return yield* startNewThread(command.title);
      case "mode":
        if (command.mode === undefined) return openList(modesModal(thread.runtimeMode));
        return yield* applyMode(command.mode);
      case "diff":
        return yield* showDiff();
      case "clear":
        view.setEntries([]);
        scrollOffset = 0;
        screen.invalidate();
        return render();
      case "stop":
        return yield* stopAgent();
      case "status":
        return appendEntry(
          "system",
          `Server: ${connection.origin} · Project: ${project.title} · Thread: ${thread.threadId} · Model: ${modelLabel()} · Mode: ${thread.runtimeMode}`,
        );
      case "exit":
        return requestExit();
      case "error":
        return showToast(command.message, "error");
      case "unknown":
        return showToast(
          `Unknown command '/${command.name}'. Press Ctrl+P or type /help.`,
          "error",
        );
    }
  });

  const handleSubmit = Effect.fn("cli.code.tui.handleSubmit")(function* (rawInput: string) {
    const trimmed = rawInput.trim();
    if (trimmed.length === 0) return;
    inputHistory.unshift(trimmed);
    if (inputHistory.length > 50) inputHistory.pop();
    historyIndex = -1;
    if (handleTuiCommand(trimmed)) return;
    const command = parseCodeSlashCommand(trimmed);
    if (command !== undefined) return yield* handleSlashCommand(command);
    yield* dispatchPrompt(trimmed);
  });

  const toggleSidebar = () => {
    if ((output.columns || 80) < 100)
      return showToast("Widen the terminal to 100 columns for the sidebar.");
    sidebarOpen = !sidebarOpen;
    render();
  };

  const runPaletteAction = (action: PaletteAction) => {
    switch (action) {
      case "sidebar":
        return toggleSidebar();
      case "models":
        return runTask(browseModels());
      case "agents":
        return runTask(openAgents());
      case "pending":
        return reopenRequests();
      case "threads":
        return runTask(openThreads());
      case "projects":
        return runTask(openProjects());
      case "new":
        return runTask(startNewThread());
      case "theme":
        return openList(themesModal(themeId));
      case "mode":
        return openList(modesModal(thread.runtimeMode));
      case "diff":
        return runTask(showDiff());
      case "stop":
        return runTask(stopAgent());
      case "quit":
        return requestExit();
    }
  };

  const chooseProvider = Effect.fn("cli.code.tui.chooseProvider")(function* (
    chosen: ServerProvider,
  ) {
    let provider = chosen;
    if (needsEnable(provider)) {
      onEnabling(provider.displayName ?? provider.instanceId);
      const enabled = yield* enableProvider(connection, provider);
      providers = enabled.providers;
      provider = enabled.provider;
    }
    if (provider.models.length === 0) {
      const detail = provider.message ? ` ${provider.message}` : "";
      showToast(
        `${provider.displayName ?? provider.instanceId} has 0 models (${provider.status}).${detail}`,
        "warning",
      );
      return openProviders();
    }
    openList(modelsModal(provider, thread.modelSelection));
  });

  const selectListItem = (list: ListModal, item: TuiModalItem) => {
    listModal = undefined;
    render();
    switch (list.modalId) {
      case "palette":
        return runPaletteAction(item.value as PaletteAction);
      case "providers":
        return runTask(chooseProvider(item.value as ServerProvider));
      case "projects":
        return runTask(startNewThread(undefined, item.value as CodeProject));
      case "all-models":
      case "models": {
        // The combined list also offers to enable a provider, whose value is the provider.
        if ("instanceId" in (item.value as object)) {
          return runTask(chooseProvider(item.value as ServerProvider));
        }
        const picked = item.value as PickedModel;
        return runTask(
          applyModel(
            { instanceId: picked.provider.instanceId, model: picked.slug },
            picked.provider.displayName ?? picked.provider.instanceId,
          ),
        );
      }
      case "themes":
        return setTheme(item.value as TuiThemeId);
      case "modes":
        return runTask(applyMode(item.value as RuntimeMode));
      case "agents":
      case "threads":
        return runTask(focusThread(item.value as ThreadId, list.modalId === "threads"));
    }
  };

  const isCancelKey = (event: KeyEvent) =>
    event.name === "escape" || (event.ctrl === true && event.str === "c");

  const handleListKey = (list: ListModal, event: KeyEvent) => {
    const filtered = filterModalItems(list.items, list.query);
    const ctrl = event.ctrl === true;
    const move = (step: number) => {
      if (filtered.length === 0) return;
      openList({ ...list, cursor: (list.cursor + step + filtered.length) % filtered.length });
    };
    if (ctrl && event.str === "q") return requestExit();
    if (isCancelKey(event)) {
      listModal = undefined;
      return render();
    }
    if (event.name === "up" || (ctrl && event.str === "p")) return move(-1);
    if (event.name === "down" || (ctrl && event.str === "n")) return move(1);
    if (filtered.length && ["home", "end", "pageup", "pagedown"].includes(event.name)) {
      const last = filtered.length - 1;
      const jump = Math.max(1, Math.min(12, (output.rows || 24) - 8));
      const cursor =
        event.name === "home"
          ? 0
          : event.name === "end"
            ? last
            : Math.max(0, Math.min(last, list.cursor + (event.name === "pageup" ? -jump : jump)));
      return openList({ ...list, cursor });
    }
    if (event.name === "left" && list.allowBack && list.query.length === 0) return openProviders();
    if (event.name === "return") {
      const picked = filtered[Math.max(0, Math.min(list.cursor, filtered.length - 1))];
      if (picked !== undefined) selectListItem(list, picked);
      return;
    }
    if (event.name === "backspace") {
      if (list.query.length > 0) {
        openList({
          ...list,
          query: list.query.slice(0, adjacentCursor(list.query, list.query.length, -1)),
          cursor: 0,
        });
      } else if (list.allowBack) {
        openProviders();
      }
      return;
    }
    if (event.name === "char" && event.str && !ctrl) {
      openList({ ...list, query: `${list.query}${event.str}`, cursor: 0 });
    }
  };

  /** A request stays pending, and hidden from other answers, until the server accepts this one. */
  const answerRequest = (
    requestId: OrchestrationV2RuntimeRequest["id"],
    response: Parameters<typeof respondToRequest>[3],
  ) => {
    view.markResponding(requestId);
    render();
    runTask(
      respondToRequest(connection, thread.threadId, requestId, response).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            view.responded(requestId);
            render();
          }),
        ),
        Effect.tapError(() =>
          Effect.sync(() => {
            view.responseFailed(requestId);
            render();
          }),
        ),
      ),
    );
  };

  const handleRequestKey = (event: KeyEvent) => {
    const request = view.request();
    if (request === undefined || shownRequest?.id !== request.id) return render();
    if (event.ctrl === true && event.str === "q") return requestExit();
    if (isCancelKey(event)) {
      view.dismiss(request.id);
      return showToast("Request still pending. Type /pending to reopen it.", "warning");
    }
    const shownFor = now() - shownRequest.since;
    const item = view.requestItem(request.id);
    if (item?.type === "user_input_request") {
      if (event.name === "return" && shownFor < REQUEST_ARM_DELAY_MS) return;
      const draft = view.questionDrafts.get(request.id) ?? questionDraft(item.questions);
      const result = questionKey(item.questions, draft, event);
      if (result.kind === "invalid") return showToast(result.reason, "warning");
      if (result.kind === "update") view.questionDrafts.set(request.id, result.draft);
      if (result.kind === "submit") {
        return answerRequest(request.id, { answers: result.answers });
      }
      return render();
    }
    const result = approvalKey(event, shownRequest.selectedIndex, shownFor);
    if (result.kind === "too-soon") shownRequest.since = now();
    if (result.kind === "select") shownRequest.selectedIndex = result.selectedIndex;
    if (result.kind === "respond") {
      return answerRequest(request.id, { decision: result.decision });
    }
    render();
  };

  const handleShortcut = (event: KeyEvent): boolean => {
    if (event.name === "pageup" || event.name === "pagedown") {
      const step = event.name === "pageup" ? pageSize : -pageSize;
      scrollOffset = Math.max(0, Math.min(maxScroll, scrollOffset + step));
      render();
      return true;
    }
    if (event.name === "f2") {
      runTask(browseModels());
      return true;
    }
    if (event.name === "escape" && !slashSuggestions().length && delegation.isWaiting()) {
      runTask(delegation.cancelWait());
      return true;
    }
    if (event.ctrl !== true) return false;
    switch (event.str) {
      case "p":
        openList(
          paletteModal({
            sidebarOpen,
            themeId,
            runtimeMode: thread.runtimeMode,
            hasPendingRequest: view.hasPendingRequest(),
          }),
        );
        return true;
      case "o":
        runTask(browseModels());
        return true;
      case "b":
        toggleSidebar();
        return true;
      case "n":
        runTask(startNewThread());
        return true;
      case "q":
        requestExit();
        return true;
      case "c":
        if (delegation.isWaiting()) runTask(delegation.cancelWait());
        else if (isRunning()) runTask(stopAgent());
        else if (composer.text.length > 0) {
          historyIndex = -1;
          setComposer(emptyComposer);
          render();
        } else requestExit();
        return true;
      default:
        return false;
    }
  };

  const browseHistory = (step: number) => {
    const next = Math.min(inputHistory.length - 1, historyIndex + step);
    if (next === historyIndex || next < -1) return;
    if (historyIndex === -1) savedDraft = composer;
    historyIndex = next;
    setComposer(next === -1 ? savedDraft : composerFrom(inputHistory[next]!));
    slashDismissed = true;
    render();
  };

  const handleComposerKey = (event: KeyEvent) => {
    const suggestions = slashSuggestions();
    const selected = suggestions[slashIndex];
    if (selected && (event.name === "up" || event.name === "down")) {
      slashIndex =
        (slashIndex + (event.name === "up" ? -1 : 1) + suggestions.length) % suggestions.length;
      return render();
    }
    if (event.name === "escape") {
      if (selected) slashDismissed = true;
      else scrollOffset = 0;
      return render();
    }
    if (
      selected &&
      (event.name === "tab" ||
        (event.name === "return" &&
          !event.shift &&
          selected.command !== composer.text.toLowerCase()))
    ) {
      historyIndex = -1;
      setComposer(composerFrom(`${selected.command} `));
      return render();
    }
    if (event.name === "return" && !event.shift) {
      const { text } = composer;
      if (!text.trim()) return;
      setComposer(emptyComposer);
      historyIndex = -1;
      render();
      return runTask(handleSubmit(text));
    }
    if (event.name === "up" || event.name === "down") {
      const cols = output.columns || 80;
      const width = Math.max(1, cols - sidebarColumns(cols, sidebarOpen) - 6);
      const direction = event.name === "up" ? -1 : 1;
      const moved = moveComposerRow(composer, width, direction);
      if (!moved) return browseHistory(-direction);
      setComposer(moved);
      return render();
    }
    const next = editComposer(composer, event);
    if (next === undefined) return;
    if (next.text !== composer.text) historyIndex = -1;
    setComposer(next);
    render();
  };

  const handleKeyEvent = (event: KeyEvent) => {
    if (modal?.kind === "list") return handleListKey(modal, event);
    if (modal !== undefined) return handleRequestKey(event);
    if (!handleShortcut(event)) handleComposerKey(event);
  };

  const pasteAnswer = (text: string) => {
    const request = view.request();
    const item = request === undefined ? undefined : view.requestItem(request.id);
    if (request === undefined || item?.type !== "user_input_request") return;
    const draft = view.questionDrafts.get(request.id) ?? questionDraft(item.questions);
    if (draft.typing) {
      view.questionDrafts.set(request.id, { ...draft, text: `${draft.text}${text}` });
    }
  };

  const handlePaste = (text: string) => {
    const singleLine = text.replaceAll(/\s+/g, " ");
    if (modal === undefined) {
      historyIndex = -1;
      setComposer(insertText(composer, text));
    } else if (modal.kind === "list") {
      listModal = { ...modal, query: `${modal.query}${singleLine}`, cursor: 0 };
    } else if (modal.kind === "question") {
      pasteAnswer(singleLine);
    }
    render();
  };

  const handleWheel = (button: number) => {
    const direction = button === 64 ? -1 : button === 65 ? 1 : 0;
    if (direction === 0) return;
    if (modal?.kind === "list") {
      const count = filterModalItems(modal.items, modal.query).length;
      if (count > 0) openList({ ...modal, cursor: (modal.cursor + direction + count) % count });
      return;
    }
    if (modal) return;
    const suggestions = slashSuggestions();
    if (suggestions.length > 0) {
      slashIndex = Math.max(0, Math.min(suggestions.length - 1, slashIndex + direction));
    } else {
      scrollOffset = Math.max(0, Math.min(maxScroll, scrollOffset - direction * 3));
    }
    render();
  };

  const handleInput = (events: ReadonlyArray<TuiInputEvent>) => {
    for (const event of events) {
      if (event.kind === "paste") handlePaste(event.text);
      else if (event.kind === "mouse") handleWheel(event.button);
      else handleKeyEvent(event);
    }
  };

  const onData = (chunk: Buffer) => {
    if (escapeTimer !== undefined) clearTimeout(escapeTimer);
    handleInput(parser.push(chunk));
    if (parser.hasPendingEscape()) {
      // @effect-diagnostics-next-line globalTimers:off -- Cleared on the next chunk and on teardown.
      escapeTimer = setTimeout(() => handleInput(parser.flush()), ESCAPE_FLUSH_MS);
    }
  };

  const onResize = () => {
    screen.invalidate();
    render();
  };

  const wasRaw = input.isRaw;
  input.setRawMode?.(true);
  input.resume();
  screen.enter();
  input.on("data", onData);
  output.on("resize", onResize);

  const spinnerFiber = yield* Effect.sync(() => {
    if (!isRunning()) return;
    spinnerIndex = (spinnerIndex + 1) % SPINNER_FRAMES.length;
    render();
  }).pipe(Effect.repeat(Schedule.spaced(Duration.millis(85))), Effect.forkScoped);

  // Losing this stream only stops the updates; the thread stream reports a lost server.
  const providerFiber = yield* followProviders(connection, (next) => {
    providers = next;
    render();
  }).pipe(Effect.ignore, Effect.forkScoped);

  const restoreTerminal = Effect.sync(() => {
    if (toastTimer !== undefined) clearTimeout(toastTimer);
    if (escapeTimer !== undefined) clearTimeout(escapeTimer);
    frames.cancel();
    input.off("data", onData);
    output.off("resize", onResize);
    // A hung-up terminal rejects mode changes; leaving must still finish.
    try {
      input.setRawMode?.(Boolean(wasRaw));
    } catch {}
    // A flowing stdin keeps the process alive after quit.
    input.pause();
    screen.leave();
  });

  yield* Effect.gen(function* () {
    render();
    yield* attachThread(thread.threadId);
    runTask(refreshGitFiles());
    refreshAgentsSoon();

    const initialPrompt = options.initialPrompt?.trim();
    if (initialPrompt) runTask(dispatchPrompt(initialPrompt));

    yield* Deferred.await(exitDeferred);
  }).pipe(
    Effect.ensuring(
      Effect.gen(function* () {
        yield* Fiber.interrupt(spinnerFiber);
        yield* Fiber.interrupt(providerFiber);
        yield* delegation.cancelWait({ quiet: true });
        if (subscription !== undefined) yield* Fiber.interrupt(subscription);
        yield* restoreTerminal;
      }),
    ),
  );
});
