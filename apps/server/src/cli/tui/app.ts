import {
  type ModelSelection,
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2ThreadStreamItem,
  type ProjectId,
  type RuntimeMode,
  type ServerProvider,
  type ThreadId,
} from "@drgloo/contracts";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schedule from "effect/Schedule";
import * as Scope from "effect/Scope";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ProcessRunner from "../../processRunner.ts";
import type { CodeServerConnection } from "../codeClient.ts";
import { planDispatchMode, queueState, type ModelOptionChoice } from "../codeConversation.ts";
import { parseCodeSlashCommand, type CodeSlashCommand } from "../codeFormatting.ts";
import {
  createThread,
  enableProvider,
  fetchAgents,
  fetchProviders,
  followThread,
  listProjectThreads,
  loadThread,
  matchAgentTarget,
  needsEnable,
  readGitStatus,
  resolveResumeTarget,
  resolveWithAutoEnable,
  respondToRequest,
  setRuntimeMode,
  stopThread,
  switchModel,
  threadStateFromProjection,
  type CodeThreadState,
  type FrameSignal,
  type ListedThread,
} from "../codeSession.ts";
import { visitThread } from "../codeThreads.ts";
import { createThreadBrowser } from "./browserController.ts";
import { slashSuggestions, TUI_HELP } from "./commands.ts";
import { composerFrom, editComposer, emptyComposer, insertText } from "./composer.ts";
import { createConversation, parseConversationCommand } from "./conversation.ts";
import { createDelegation } from "./delegation.ts";
import { listKey } from "./listKeys.ts";
import { branchOf, describeDiff, findProject } from "./projectContext.ts";
import { createTerminalInputParser, type TuiInputEvent } from "./inputParser.ts";
import {
  filterModalItems,
  renderTuiFrame,
  type TuiModalItem,
  type TuiModalState,
  type TuiRenderState,
  type TuiSidebarAgent,
  type TuiSidebarFile,
} from "./layout.ts";
import {
  agentsModal,
  modelsModal,
  modesModal,
  paletteModal,
  providersModal,
  themesModal,
  type ListModal,
  type PaletteAction,
  type PickedModel,
} from "./modals.ts";
import { createRequestController, type RequestResponse } from "./requestController.ts";
import { AlternateScreen } from "./screen.ts";
import { TUI_THEME_IDS, TUI_THEMES, type TuiThemeId } from "./themes.ts";
import { createThreadView } from "./threadView.ts";

type KeyEvent = Extract<TuiInputEvent, { kind: "key" }>;
type ToastTone = "info" | "success" | "warning" | "error";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;
const ESCAPE_FLUSH_MS = 50;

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
  // Follows the open thread, which may belong to any project.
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
  let focusSequence = 0;
  // A thread resumed with `--thread` counts as seen once its first snapshot arrives.
  let visitOnSnapshot = true;

  const isRunning = () => sending || view.hasActiveRun();
  const modelLabel = () => `${thread.modelSelection.instanceId}/${thread.modelSelection.model}`;
  const workspaceDirectory = () => thread.worktreePath ?? project.workspaceRoot;

  /** The visible modal: a list the user opened, else the oldest pending request. */
  const deriveModal = (): TuiModalState | undefined => {
    if (listModal === undefined && !browser.isOpen()) return requests.modal();
    requests.hide();
    return listModal;
  };

  const render = () => {
    modal = deriveModal();
    const size = { rows: output.rows || 24, cols: output.columns || 80 };
    if (browser.isOpen()) {
      return screen.render(browser.frame(size, TUI_THEMES[themeId], toast?.text));
    }
    const projection = view.projection;
    const running = isRunning();
    const result = renderTuiFrame({
      ...size,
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
      entries: view.visibleEntries(),
      scrollOffset,
      running,
      runningHint: !running
        ? undefined
        : planDispatchMode({ projection, running, alternate: false }) === "queue"
          ? "Enter queues · Ctrl+C stops"
          : "Enter steers · Ctrl+S queues · Ctrl+C stops",
      tray: conversation.tray(),
      spinnerFrame: SPINNER_FRAMES[spinnerIndex] ?? "⠋",
      statusLabel: view.statusLabel,
      inputText: composer.text,
      inputCursor: composer.cursor,
      slashSuggestions: slashSuggestions(composer.text),
      agents,
      modifiedFiles,
      modal,
      toast,
    });
    maxScroll = result.maxScroll;
    scrollOffset = Math.min(scrollOffset, maxScroll);
    screen.render(result.frame);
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
    // The transcript is covered while browsing, so a failure also needs the footer.
    if (kind === "error" && browser.isOpen()) return showToast(text, "error");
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
    const directory = workspaceDirectory();
    const files = yield* readGitStatus(directory).pipe(Effect.provide(ProcessRunner.layer));
    if (directory !== workspaceDirectory()) return files;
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

  const refreshProviders = Effect.fn("cli.code.tui.refreshProviders")(function* () {
    providers = yield* fetchProviders(connection);
    render();
  });

  const onEnabling = (label: string) => showToast(`Enabling ${label} and loading models…`);

  const markVisited = (opened: boolean) => {
    const projection = view.projection;
    if (projection === undefined) return;
    runTask(
      visitThread(connection, {
        threadId: projection.thread.id,
        visitedAt: DateTime.formatIso(projection.updatedAt),
        opened,
      }),
    );
  };

  const applyFrame = (frame: OrchestrationV2ThreadStreamItem): FrameSignal => {
    if (frame.kind === "snapshot") {
      thread = threadStateFromProjection(frame.projection, thread.branch);
      scrollOffset = 0;
    }
    const outcome = view.apply(frame, modelLabel());
    if (visitOnSnapshot && frame.kind === "snapshot") {
      visitOnSnapshot = false;
      markVisited(true);
    }
    // Model and mode changed from another client show up here too.
    if (frame.kind === "event" && view.projection !== undefined) {
      thread = threadStateFromProjection(view.projection, thread.branch);
    }
    if (outcome.finishedRun) markVisited(false);
    if (outcome.finishedRun) runTask(Effect.andThen(refreshGitFiles(), refreshAgents()));
    if (outcome.agentsChanged) runTask(refreshAgents());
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

  const attachThread = Effect.fn("cli.code.tui.attachThread")(function* (threadId: ThreadId) {
    if (subscription !== undefined) yield* Fiber.interrupt(subscription);
    subscriptionLost = false;
    sending = false;
    view.resetLive();
    subscription = yield* followThread(connection, threadId, (frame) =>
      Effect.sync(() => (thread.threadId === threadId ? applyFrame(frame) : "continue")),
    ).pipe(
      Effect.matchCauseEffect({
        onSuccess: () => Effect.sync(() => reportLostSubscription("The server closed the stream.")),
        onFailure: (cause) =>
          Effect.sync(() => {
            if (!Cause.hasInterruptsOnly(cause)) {
              reportLostSubscription(String(Cause.squash(cause)));
            }
          }),
      }),
      Effect.forkScoped,
    );
  });

  const projectById = (projectId: ProjectId) =>
    projectId === project.id
      ? Effect.succeed(project)
      : findProject(connection, browser.snapshot(), projectId);

  const adoptProject = (next: RunTuiAppOptions["project"]) => {
    if (next.id === project.id) return;
    project = { id: next.id, title: next.title, workspaceRoot: next.workspaceRoot };
    listedThreads = [];
    modifiedFiles = [];
  };

  /** Loads a thread before leaving the current one, so a bad id changes nothing. */
  const focusThread = Effect.fn("cli.code.tui.focusThread")(function* (
    threadId: ThreadId,
    asRoot: boolean,
  ) {
    const sequence = ++focusSequence;
    visitOnSnapshot = false;
    const projection = yield* loadThread(connection, threadId);
    const nextProject = yield* projectById(projection.thread.projectId);
    const branch =
      projection.thread.branch ??
      (yield* branchOf(projection.thread.worktreePath ?? nextProject.workspaceRoot));
    // A later pick wins over a slower earlier one.
    if (sequence !== focusSequence) return;
    adoptProject(nextProject);
    thread = threadStateFromProjection(projection, branch);
    if (asRoot) {
      rootThreadId = thread.threadId;
      delegatedIds = [];
    }
    scrollOffset = 0;
    yield* attachThread(thread.threadId);
    view.load(projection);
    markVisited(true);
    showToast(`Opened ${thread.title}`, "success");
    yield* Effect.all([refreshGitFiles(), refreshAgents()]);
  });

  const startNewThread = Effect.fn("cli.code.tui.startNewThread")(function* (
    title?: string,
    projectId: ProjectId = project.id,
  ) {
    const sequence = ++focusSequence;
    const snapshot = browser.snapshot();
    const target = yield* projectById(projectId);
    const modelSelection =
      projectId === project.id
        ? thread.modelSelection
        : (snapshot?.projects.find((entry) => entry.id === projectId)?.defaultModelSelection ??
          thread.modelSelection);
    const branch = yield* branchOf(target.workspaceRoot);
    const threadTitle = title ?? `${target.title} (CLI)`;
    const threadId = yield* createThread(connection, {
      projectId,
      title: threadTitle,
      modelSelection,
      runtimeMode: thread.runtimeMode,
    });
    if (sequence !== focusSequence) return;
    adoptProject(target);
    thread = {
      threadId,
      projectId,
      title: threadTitle,
      modelSelection,
      runtimeMode: thread.runtimeMode,
      branch,
      worktreePath: null,
    };
    rootThreadId = threadId;
    delegatedIds = [];
    scrollOffset = 0;
    view.setEntries([]);
    yield* attachThread(threadId);
    showToast(`Started new thread in ${target.title}`, "success");
    yield* Effect.all([refreshGitFiles(), refreshAgents()]);
  });

  const dispatchPrompt = Effect.fn("cli.code.tui.dispatchPrompt")(function* (
    text: string,
    delivery?: { readonly alternate?: boolean; readonly mode?: "queue" | "steer" },
  ) {
    if (subscriptionLost) yield* attachThread(thread.threadId);
    scrollOffset = 0;
    yield* conversation.send(text, delivery);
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

  const openAgents = Effect.fn("cli.code.tui.openAgents")(function* () {
    yield* refreshAgents();
    openList(agentsModal(agents));
  });

  const openThreads = () => {
    listModal = undefined;
    browser.open();
  };

  const reopenRequests = () => {
    view.reopenDismissed();
    listModal = undefined;
    if (view.request() === undefined) showToast("Nothing is waiting for an answer.");
    render();
  };

  const showDiff = Effect.fn("cli.code.tui.showDiff")(function* () {
    appendEntry("system", describeDiff(yield* refreshGitFiles()));
  });

  const conversation = createConversation({
    connection,
    providers: () => providers,
    selection: () => thread.modelSelection,
    applySelection: Effect.fn("cli.code.tui.applySelection")(function* (next: ModelSelection) {
      yield* switchModel(connection, thread.threadId, next);
      thread = { ...thread, modelSelection: next };
    }),
    openList: (next) => openList(next),
    dispatch: (text, mode) => dispatchPrompt(text, { mode }),
    threadId: () => thread.threadId,
    cwd: workspaceDirectory,
    projection: () => view.projection,
    running: isRunning,
    sending: (active) => {
      sending = active;
      if (active) view.startRun();
    },
    restoreInput: (text) => {
      if (composer.text.length === 0) composer = composerFrom(text);
    },
    showToast,
    render,
  });

  const browser = createThreadBrowser({
    connection,
    render,
    rows: () => output.rows || 24,
    run: runTask,
    activeThreadId: () => thread.threadId,
    onOpen: (threadId) => runTask(focusThread(threadId, true)),
    onCreate: (projectId) => runTask(startNewThread(undefined, projectId)),
    onQuit: requestExit,
  });

  const requests = createRequestController({
    view,
    now,
    render,
    requestExit,
    showToast: (text) => showToast(text, "warning"),
    respond: (requestId, response) => answerRequest(requestId, response),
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
        appendEntry("system", TUI_HELP);
        return;
      case "providers":
        return yield* browseProviders();
      case "model": {
        if (command.query === undefined) return yield* browseProviders();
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
        return openThreads();
      case "resume": {
        if (listedThreads.length === 0) {
          listedThreads = yield* listProjectThreads(connection, project.id, 25);
        }
        const threadId = yield* resolveResumeTarget(
          connection,
          project.id,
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

  const handleSubmit = Effect.fn("cli.code.tui.handleSubmit")(function* (
    rawInput: string,
    alternate = false,
  ) {
    const trimmed = rawInput.trim();
    if (trimmed.length === 0) {
      if (conversation.attachments().length > 0) yield* dispatchPrompt("", { alternate });
      return;
    }
    inputHistory.unshift(trimmed);
    if (inputHistory.length > 50) inputHistory.pop();
    historyIndex = -1;
    if (handleTuiCommand(trimmed)) return;
    const conversationCommand = parseConversationCommand(trimmed);
    if (conversationCommand !== undefined) {
      return yield* conversation.handle(conversationCommand);
    }
    const command = parseCodeSlashCommand(trimmed);
    if (command !== undefined) return yield* handleSlashCommand(command);
    yield* dispatchPrompt(trimmed, { alternate });
  });

  const runPaletteAction = (action: PaletteAction) => {
    switch (action) {
      case "models":
        return runTask(browseProviders());
      case "sidebar":
        sidebarOpen = !sidebarOpen;
        return render();
      case "agents":
        return runTask(openAgents());
      case "pending":
        return reopenRequests();
      case "threads":
        return openThreads();
      case "options":
        return conversation.openOptions(false);
      case "promote":
        return runTask(conversation.queue("promote"));
      case "unqueue":
        return runTask(conversation.queue("cancel"));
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
      case "models": {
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
      case "options":
        return runTask(conversation.applyOption(item.value as ModelOptionChoice));
      case "agents":
        return runTask(focusThread(item.value as ThreadId, false));
    }
  };

  const handleListKey = (list: ListModal, event: KeyEvent) => {
    const result = listKey(list, event);
    if (result.kind === "update") return openList(result.modal);
    if (result.kind === "back") return openProviders();
    if (result.kind === "select") return selectListItem(list, result.item);
    if (result.kind === "close") {
      listModal = undefined;
      render();
    }
  };

  /** A request stays pending, and hidden from other answers, until the server accepts this one. */
  const answerRequest = (
    requestId: OrchestrationV2RuntimeRequest["id"],
    response: RequestResponse,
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

  const handleShortcut = (event: KeyEvent): boolean => {
    if (event.name === "pageup" || event.name === "pagedown") {
      const step = event.name === "pageup" ? 8 : -8;
      scrollOffset = Math.max(0, Math.min(maxScroll, scrollOffset + step));
      render();
      return true;
    }
    if (event.name === "f2") {
      runTask(browseProviders());
      return true;
    }
    if (event.name === "escape" && delegation.isWaiting()) {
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
            hasQueue:
              view.projection !== undefined && queueState(view.projection).queuedRuns.length > 0,
          }),
        );
        return true;
      case "o":
        runTask(browseProviders());
        return true;
      case "t":
        openThreads();
        return true;
      case "s": {
        const { text } = composer;
        composer = emptyComposer;
        render();
        runTask(handleSubmit(text, true));
        return true;
      }
      case "b":
        sidebarOpen = !sidebarOpen;
        render();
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
          composer = emptyComposer;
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
    historyIndex = next;
    composer = composerFrom(inputHistory[historyIndex] ?? "");
    render();
  };

  const handleComposerKey = (event: KeyEvent) => {
    if (event.name === "tab") {
      const first = slashSuggestions(composer.text)[0];
      if (first === undefined) return;
      composer = composerFrom(`${first.command} `);
      return render();
    }
    if (event.name === "return" && !event.shift) {
      const { text } = composer;
      composer = emptyComposer;
      render();
      return runTask(handleSubmit(text));
    }
    if ((event.name === "up" || event.name === "down") && !composer.text.includes("\n")) {
      return browseHistory(event.name === "up" ? 1 : -1);
    }
    const next = editComposer(composer, event);
    if (next === undefined) return;
    composer = next;
    render();
  };

  const handleKeyEvent = (event: KeyEvent) => {
    if (browser.isOpen()) return browser.handleKey(event);
    if (modal?.kind === "list") return handleListKey(modal, event);
    if (modal !== undefined) return requests.handleKey(event);
    if (!handleShortcut(event)) handleComposerKey(event);
  };

  const handlePaste = (text: string) => {
    const singleLine = text.replaceAll(/\s+/g, " ");
    if (browser.isOpen()) return browser.paste(singleLine);
    if (modal === undefined) {
      composer = insertText(composer, text);
    } else if (modal.kind === "list") {
      listModal = { ...modal, query: `${modal.query}${singleLine}`, cursor: 0 };
    } else if (modal.kind === "question") {
      requests.paste(singleLine);
    }
    render();
  };

  const handleWheel = (button: number) => {
    const direction = button === 64 ? -1 : button === 65 ? 1 : 0;
    if (direction === 0) return;
    if (browser.isOpen()) return browser.scroll(direction);
    if (modal?.kind === "list") {
      const count = filterModalItems(modal.items, modal.query).length;
      if (count > 0) openList({ ...modal, cursor: (modal.cursor + direction + count) % count });
      return;
    }
    scrollOffset = Math.max(0, Math.min(maxScroll, scrollOffset - direction * 3));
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
    if (!isRunning() || browser.isOpen()) return;
    spinnerIndex = (spinnerIndex + 1) % SPINNER_FRAMES.length;
    render();
  }).pipe(Effect.repeat(Schedule.spaced(Duration.millis(85))), Effect.forkScoped);

  const restoreTerminal = Effect.sync(() => {
    if (toastTimer !== undefined) clearTimeout(toastTimer);
    if (escapeTimer !== undefined) clearTimeout(escapeTimer);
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
    // `--thread` can name a thread of another project than the starting directory.
    if (thread.projectId !== undefined && thread.projectId !== project.id) {
      adoptProject(yield* projectById(thread.projectId));
      const directory = thread.worktreePath ?? project.workspaceRoot;
      thread = { ...thread, branch: yield* branchOf(directory) };
    }
    yield* attachThread(thread.threadId);
    yield* Effect.all([refreshGitFiles(), refreshAgents()]).pipe(Effect.ignore);
    render();

    const initialPrompt = options.initialPrompt?.trim();
    if (initialPrompt) runTask(dispatchPrompt(initialPrompt));

    yield* Deferred.await(exitDeferred);
  }).pipe(
    Effect.ensuring(
      Effect.gen(function* () {
        yield* Fiber.interrupt(spinnerFiber);
        yield* delegation.cancelWait({ quiet: true });
        yield* browser.stop;
        if (subscription !== undefined) yield* Fiber.interrupt(subscription);
        yield* restoreTerminal;
      }),
    ),
  );
});
