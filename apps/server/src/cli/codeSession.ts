// UI-free session operations shared by the plain REPL and the full-screen TUI of `tempo code`.
import * as NodeCrypto from "node:crypto";

import {
  CommandId,
  GitRefName,
  MessageId,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
  type RuntimeRequestId,
} from "@drgloo/contracts/baseSchemas";
import { type ModelSelection } from "@drgloo/contracts/modelSelection";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationV2ThreadLaunchWorkspaceStrategy,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2ThreadStreamItem,
  type OrchestrationV2UserInputQuestion,
} from "@drgloo/contracts/orchestrationV2";
import { type ProviderApprovalDecision, type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { WS_METHODS } from "@drgloo/contracts/rpc";
import { type ServerProvider } from "@drgloo/contracts/server";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Runtime from "effect/Runtime";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import * as ProcessRunner from "../processRunner.ts";
import type { CodeServerConnection } from "./codeClient.ts";
import {
  type AgentListEntry,
  type ResolvedProviderModel,
  resolveProviderModelSelection,
} from "./codeFormatting.ts";

export class CodeCliError extends Schema.TaggedError<CodeCliError>()("CodeCliError", {
  detail: Schema.String,
}) {
  override readonly [Runtime.errorReported] = false;
  override get message(): string {
    return this.detail;
  }
}

const failWith = (prefix: string) => (cause: unknown) =>
  new CodeCliError({ detail: `${prefix}: ${String(cause)}` });

export const newCommandId = () => CommandId.make(NodeCrypto.randomUUID());
const newMessageId = () => MessageId.make(NodeCrypto.randomUUID());
const newThreadId = () => ThreadId.make(NodeCrypto.randomUUID());

const TERMINAL_RUN_STATUSES: ReadonlySet<string> = new Set([
  "completed",
  "failed",
  "cancelled",
  "interrupted",
  "rolled_back",
]);

export const isTerminalRunStatus = (status: string): boolean => TERMINAL_RUN_STATUSES.has(status);

/** `waiting` (on an approval or question) is still unfinished. */
export const isAgentFinished = (status: string): boolean =>
  status === "idle" || isTerminalRunStatus(status);

const ToolResult = Schema.Struct({
  isError: Schema.optional(Schema.Boolean),
  structuredContent: Schema.optional(Schema.Unknown),
  content: Schema.optional(
    Schema.Array(Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) })),
  ),
});
const decodeToolResult = Schema.decodeUnknownEffect(ToolResult);

export const callMcpTool = Effect.fn("cli.code.callMcpTool")(function* <
  S extends Schema.Decoder<unknown>,
>(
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

const ThreadListResult = Schema.Struct({
  threads: Schema.Array(
    Schema.Struct({
      threadId: ThreadId,
      projectId: ProjectId,
      title: Schema.String,
      status: Schema.String,
      providerInstanceId: Schema.String,
      model: Schema.String,
    }),
  ),
  nextCursor: Schema.NullOr(Schema.Int),
});

export type ListedThread = (typeof ThreadListResult.Type)["threads"][number];

/** Threads newest first, from one project or, without `projectId`, from all of them. */
export const listThreads = Effect.fn("cli.code.listThreads")(function* (
  connection: CodeServerConnection,
  options: {
    readonly projectId?: ProjectId | undefined;
    readonly titleContains?: string | undefined;
    readonly limit: number;
  },
) {
  const { projectId, titleContains, limit } = options;
  const page = yield* callMcpTool(
    connection,
    "tempo_thread_list",
    {
      ...(projectId === undefined ? { allProjects: true } : { projectId }),
      ...(titleContains === undefined ? {} : { titleContains }),
      includeSubagents: false,
      limit,
    },
    ThreadListResult,
  );
  return page.threads;
});

const ProjectListResult = Schema.Struct({
  projects: Schema.Array(
    Schema.Struct({ id: ProjectId, title: Schema.String, workspaceRoot: Schema.String }),
  ),
  nextCursor: Schema.NullOr(Schema.Int),
});

export type CodeProject = (typeof ProjectListResult.Type)["projects"][number];

export const listProjects = Effect.fn("cli.code.listProjects")(function* (
  connection: CodeServerConnection,
) {
  const projects: Array<CodeProject> = [];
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
  return projects;
});

export const fetchProviders = Effect.fn("cli.code.fetchProviders")(function* (
  connection: CodeServerConnection,
) {
  const config = yield* connection.rpc[WS_METHODS.serverGetConfig]({}).pipe(
    Effect.mapError(failWith("Failed to load server config")),
  );
  return config.providers;
});

/**
 * Reports the providers whenever the server's view of them changes. A server that just started is
 * still probing them, so the list read at startup shows none ready.
 */
export const followProviders = Effect.fn("cli.code.followProviders")(function* (
  connection: CodeServerConnection,
  onProviders: (providers: ReadonlyArray<ServerProvider>) => void,
) {
  yield* connection.rpc[WS_METHODS.subscribeServerConfig]({ omitKeybindings: true }).pipe(
    Stream.runForEach((event) =>
      Effect.sync(() => {
        if (event.type === "snapshot") onProviders(event.config.providers);
        else if (event.type === "providerStatuses") onProviders(event.payload.providers);
      }),
    ),
  );
});

export const enableProvider = Effect.fn("cli.code.enableProvider")(function* (
  connection: CodeServerConnection,
  provider: ServerProvider,
) {
  const label = provider.displayName ?? provider.instanceId;
  if (!provider.enabled || provider.status === "disabled") {
    // Without the current entry an upsert would drop its configuration, so stop here on failure.
    const settings = yield* connection.rpc[WS_METHODS.serverGetSettings]({}).pipe(
      Effect.mapError(failWith(`Could not read settings to enable ${label}`)),
    );
    const entry = settings.providerInstances[provider.instanceId];
    const config =
      entry?.config !== null && typeof entry?.config === "object" && !Array.isArray(entry.config)
        ? (entry.config as Record<string, unknown>)
        : {};
    yield* connection.rpc[WS_METHODS.serverUpdateSettings]({
      patch: {},
      providerInstanceMutation: {
        operation: "upsert",
        instanceId: provider.instanceId,
        instance: {
          ...(entry ?? { driver: provider.driver }),
          enabled: true,
          config: { ...config, enabled: true },
        },
      },
    }).pipe(Effect.mapError(failWith(`Could not enable ${label}`)));
  }

  yield* connection.rpc[WS_METHODS.serverRefreshProviders]({
    instanceId: provider.instanceId,
    fresh: true,
    refreshModels: true,
  }).pipe(Effect.mapError(failWith(`Could not refresh ${label}`)));

  const providers = yield* fetchProviders(connection);
  return {
    providers,
    provider: providers.find((entry) => entry.instanceId === provider.instanceId) ?? provider,
  };
});

export const needsEnable = (provider: ServerProvider): boolean =>
  !provider.enabled || provider.status === "disabled" || provider.models.length === 0;

/** The unavailable provider a `provider[/model]` query names, if enabling one could satisfy it. */
function findProviderToEnable(
  providers: ReadonlyArray<ServerProvider>,
  query: string,
): ServerProvider | undefined {
  const token = (query.split("/")[0] ?? "").trim().toLowerCase();
  if (token.length === 0) return undefined;
  const candidates = providers.filter(needsEnable);
  return (
    candidates.find(
      (provider) =>
        provider.instanceId.toLowerCase() === token ||
        provider.driver.toLowerCase() === token ||
        (provider.displayName ?? "").toLowerCase() === token,
    ) ?? candidates.find((provider) => provider.instanceId.toLowerCase().startsWith(token))
  );
}

export const resolveWithAutoEnable = Effect.fn("cli.code.resolveWithAutoEnable")(
  function* (options: {
    readonly connection: CodeServerConnection;
    readonly providers: ReadonlyArray<ServerProvider>;
    readonly query: string;
    readonly preferredProviderId?: string | undefined;
    readonly onEnabling?: ((label: string) => void) | undefined;
  }) {
    const resolve = (providers: ReadonlyArray<ServerProvider>) =>
      resolveProviderModelSelection(providers, options.query, {
        preferredProviderId: options.preferredProviderId,
      });
    const direct = resolve(options.providers);
    const target =
      "error" in direct ? findProviderToEnable(options.providers, options.query) : undefined;
    if (target === undefined) {
      return { providers: options.providers, resolved: direct };
    }
    options.onEnabling?.(target.displayName ?? target.instanceId);
    const { providers } = yield* enableProvider(options.connection, target);
    return { providers, resolved: resolve(providers) };
  },
);

export interface CodeThreadState {
  readonly threadId: ThreadId;
  readonly title: string;
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: RuntimeMode;
  readonly branch: string | null;
  readonly worktreePath: string | null;
}

export function threadStateFromProjection(
  projection: OrchestrationV2ThreadProjection,
  fallbackBranch: string | null,
): CodeThreadState {
  return threadStateFromThread(projection.thread, fallbackBranch);
}

export function threadStateFromThread(
  thread: OrchestrationV2ThreadProjection["thread"],
  fallbackBranch: string | null,
): CodeThreadState {
  return {
    threadId: thread.id,
    title: thread.title,
    modelSelection: thread.modelSelection,
    runtimeMode: thread.runtimeMode,
    branch: thread.branch ?? fallbackBranch,
    worktreePath: thread.worktreePath,
  };
}

export const loadThread = Effect.fn("cli.code.loadThread")(function* (
  connection: CodeServerConnection,
  threadId: ThreadId,
) {
  return yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.getThreadProjection]({ threadId }).pipe(
    Effect.mapError(() => new CodeCliError({ detail: `Could not load thread ${threadId}.` })),
  );
});

export const createThread = Effect.fn("cli.code.createThread")(function* (
  connection: CodeServerConnection,
  input: {
    readonly projectId: ProjectId;
    readonly title: string;
    readonly modelSelection: ModelSelection;
    readonly runtimeMode: RuntimeMode;
  },
) {
  const threadId = newThreadId();
  yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
    type: "thread.create",
    createdBy: "user",
    creationSource: "server",
    commandId: newCommandId(),
    threadId,
    projectId: input.projectId,
    title: TrimmedNonEmptyString.make(input.title.trim()),
    modelSelection: input.modelSelection,
    runtimeMode: input.runtimeMode,
    interactionMode: "default",
    branch: null,
    worktreePath: null,
  }).pipe(Effect.mapError(failWith("Could not create thread")));
  return threadId;
});

function titleSeedFor(text: string) {
  const seed = text.trim().split("\n")[0]!.slice(0, 50).trim();
  return seed.length > 0 ? { titleSeed: TrimmedNonEmptyString.make(seed) } : {};
}

export const sendMessage = Effect.fn("cli.code.sendMessage")(function* (
  connection: CodeServerConnection,
  threadId: ThreadId,
  text: string,
) {
  yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
    type: "message.dispatch",
    createdBy: "user",
    creationSource: "server",
    commandId: newCommandId(),
    threadId,
    messageId: newMessageId(),
    text,
    // The server titles a still-unnamed thread from its first message, as for desktop and web.
    ...titleSeedFor(text),
    attachments: [],
    dispatchMode: { type: "start_immediately" },
  }).pipe(Effect.mapError(failWith("Failed to send message")));
});

export const stopThread = Effect.fn("cli.code.stopThread")(function* (
  connection: CodeServerConnection,
  threadId: ThreadId,
) {
  yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
    type: "thread.stop",
    commandId: newCommandId(),
    threadId,
    stopDelegatedTasks: true,
  }).pipe(Effect.mapError(failWith("Could not stop the agent")));
});

export const setRuntimeMode = Effect.fn("cli.code.setRuntimeMode")(function* (
  connection: CodeServerConnection,
  threadId: ThreadId,
  runtimeMode: RuntimeMode,
) {
  yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
    type: "thread.runtime-mode.set",
    commandId: newCommandId(),
    threadId,
    runtimeMode,
  }).pipe(Effect.mapError(failWith("Could not update mode")));
});

export const switchModel = Effect.fn("cli.code.switchModel")(function* (
  connection: CodeServerConnection,
  threadId: ThreadId,
  modelSelection: ModelSelection,
) {
  const dispatch = connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand];
  yield* dispatch({
    type: "thread.model-selection.set",
    commandId: newCommandId(),
    threadId,
    modelSelection,
  }).pipe(
    Effect.catch(() =>
      dispatch({
        type: "provider.switch",
        commandId: newCommandId(),
        threadId,
        modelSelection,
      }),
    ),
    Effect.mapError(failWith("Could not switch model")),
  );
});

export const respondToRequest = Effect.fn("cli.code.respondToRequest")(function* (
  connection: CodeServerConnection,
  threadId: ThreadId,
  requestId: RuntimeRequestId,
  response:
    | { readonly decision: ProviderApprovalDecision }
    | { readonly answers: Readonly<Record<string, string | ReadonlyArray<string>>> },
) {
  yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
    type: "runtime-request.respond",
    commandId: newCommandId(),
    threadId,
    requestId,
    ...response,
  }).pipe(Effect.mapError(failWith("Could not send your response")));
});

export type QuestionAnswer =
  | { readonly kind: "answer"; readonly value: string | ReadonlyArray<string> }
  | { readonly kind: "skip" }
  | { readonly kind: "invalid"; readonly reason: string };

/** What to submit for one question, given checked option indexes and any typed text. */
export function resolveQuestionAnswer(
  question: OrchestrationV2UserInputQuestion,
  input: { readonly selected: ReadonlyArray<number>; readonly text: string },
): QuestionAnswer {
  const text = input.text.trim();
  const requiresSelections =
    question.multiSelect === true &&
    question.required === true &&
    question.minSelections !== undefined;
  if (text.length > 0 && question.allowCustomAnswer !== false && !requiresSelections) {
    return { kind: "answer", value: text };
  }
  const values = input.selected.flatMap((index) => {
    const option = question.options[index];
    return option === undefined ? [] : [option.value ?? option.label];
  });
  if (question.options.length === 0) {
    return question.required === false
      ? { kind: "answer", value: "" }
      : { kind: "invalid", reason: "Type an answer." };
  }
  if (question.multiSelect === true) {
    if (values.length === 0 && question.required !== true) return { kind: "answer", value: [] };
    const minimum = question.minSelections ?? 1;
    return values.length >= minimum
      ? { kind: "answer", value: values }
      : { kind: "invalid", reason: `Choose at least ${minimum}.` };
  }
  const [value] = values;
  if (value !== undefined) return { kind: "answer", value };
  return question.required === false
    ? { kind: "skip" }
    : { kind: "invalid", reason: "Choose an option." };
}

/** Reads a typed reply: option numbers ("2" or "1,3"), otherwise a custom answer. */
export function parseQuestionReply(
  question: OrchestrationV2UserInputQuestion,
  reply: string,
): QuestionAnswer {
  const trimmed = reply.trim();
  const numbers = /^\d+(?:[\s,]+\d+)*$/.test(trimmed)
    ? [...new Set(trimmed.split(/[\s,]+/).map(Number))]
    : [];
  const picksOptions =
    numbers.length > 0 &&
    numbers.every((value) => value >= 1 && value <= question.options.length) &&
    (question.multiSelect === true || numbers.length === 1);
  if (picksOptions) {
    return resolveQuestionAnswer(question, {
      selected: numbers.map((value) => value - 1),
      text: "",
    });
  }
  if (trimmed.length > 0 && question.options.length > 0 && question.allowCustomAnswer === false) {
    return { kind: "invalid", reason: "Answer with an option number." };
  }
  return resolveQuestionAnswer(question, { selected: [], text: trimmed });
}

type TextDeltaResult =
  | { readonly kind: "append"; readonly chunk: string; readonly text: string }
  | { readonly kind: "duplicate" }
  | { readonly kind: "gap" };

function applyTextDelta(
  current: string,
  delta: { readonly offset: number; readonly chunk: string },
): TextDeltaResult {
  if (delta.offset > current.length) return { kind: "gap" };
  const chunk = delta.chunk.slice(current.length - delta.offset);
  return chunk.length === 0
    ? { kind: "duplicate" }
    : { kind: "append", chunk, text: `${current}${chunk}` };
}

type TextDeltaFrame = Extract<OrchestrationV2ThreadStreamItem, { kind: "text-delta" }>;

/**
 * Applies a delta to the streamed texts, keyed by message id or proposed-plan turn item id.
 * Returns undefined for deltas nothing here displays (reasoning, untracked items).
 */
export function applyDeltaFrame(texts: Map<string, string>, frame: TextDeltaFrame) {
  const isMessage = frame.target === "message";
  const id: string | undefined = isMessage
    ? frame.id
    : (("mirrorItemId" in frame ? frame.mirrorItemId : undefined) ??
      (frame.target === "turn-item" ? frame.id : undefined));
  if (id === undefined || (!isMessage && !texts.has(id))) return undefined;
  const result = applyTextDelta(texts.get(id) ?? "", frame);
  if (result.kind === "append") texts.set(id, result.text);
  return {
    target: isMessage ? ("message" as const) : ("plan" as const),
    id,
    result,
    done: "done" in frame && frame.done === true,
  };
}

export type FrameSignal = "continue" | "resync" | "done";

/**
 * Follows a thread, resubscribing for a fresh snapshot when `handle` reports a gap. Returns true
 * when `handle` finished it and false when the server ended the stream.
 */
export const followThread = Effect.fn("cli.code.followThread")(function* <E, R>(
  connection: CodeServerConnection,
  threadId: ThreadId,
  handle: (frame: OrchestrationV2ThreadStreamItem) => Effect.Effect<FrameSignal, E, R>,
) {
  for (;;) {
    let last: FrameSignal = "continue";
    yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.subscribeThread]({
      threadId,
      acceptTextDeltas: true,
      // Only the recent window is shown, so long threads need not send their whole history.
      acceptBoundedSnapshot: true,
      acceptPrunedOffWindowMessages: true,
    }).pipe(
      Stream.mapEffect(handle),
      Stream.takeUntil((signal) => signal !== "continue"),
      Stream.runForEach((signal) =>
        Effect.sync(() => {
          last = signal;
        }),
      ),
    );
    if ((last as FrameSignal) !== "resync") return (last as FrameSignal) === "done";
  }
});

interface LaunchContext {
  readonly connection: CodeServerConnection;
  readonly projectId: ProjectId;
  readonly runtimeMode: RuntimeMode;
  readonly worktree?: string | undefined;
}

const launchTask = Effect.fn("cli.code.launchTask")(function* (
  context: LaunchContext,
  target: ResolvedProviderModel,
  title: string,
  task: string,
) {
  const workspaceStrategy: OrchestrationV2ThreadLaunchWorkspaceStrategy =
    context.worktree !== undefined
      ? { type: "worktree", baseRef: GitRefName.make(context.worktree) }
      : { type: "root" };
  const launched = yield* context.connection.rpc[ORCHESTRATION_V2_WS_METHODS.launchThread]({
    commandId: newCommandId(),
    projectId: context.projectId,
    title: TrimmedNonEmptyString.make(title.trim()),
    modelSelection: { instanceId: target.providerInstanceId, model: target.model },
    runtimeMode: context.runtimeMode,
    interactionMode: "default",
    workspaceStrategy,
    initialMessage: { text: task, attachments: [] },
  }).pipe(Effect.mapError(failWith("Failed to delegate task")));
  return launched.threadId;
});

export const delegateTask = Effect.fn("cli.code.delegateTask")(function* (
  options: LaunchContext & {
    readonly providers: ReadonlyArray<ServerProvider>;
    readonly target: string;
    readonly task: string;
    readonly onEnabling?: ((label: string) => void) | undefined;
  },
) {
  const { providers, resolved } = yield* resolveWithAutoEnable({
    connection: options.connection,
    providers: options.providers,
    query: options.target,
    onEnabling: options.onEnabling,
  });
  if ("error" in resolved) return yield* new CodeCliError({ detail: resolved.error });
  const threadId = yield* launchTask(options, resolved, options.task.slice(0, 72), options.task);
  return { providers, target: resolved, threadId };
});

/** Resolves every target before launching any; launch failures are reported per target. */
export const fanOutTask = Effect.fn("cli.code.fanOutTask")(function* (
  options: LaunchContext & {
    readonly providers: ReadonlyArray<ServerProvider>;
    readonly targets: ReadonlyArray<string>;
    readonly task: string;
    readonly onEnabling?: ((label: string) => void) | undefined;
  },
) {
  let providers = options.providers;
  const resolvedTargets: Array<ResolvedProviderModel> = [];
  for (const query of options.targets) {
    const result = yield* resolveWithAutoEnable({
      connection: options.connection,
      providers,
      query,
      onEnabling: options.onEnabling,
    });
    providers = result.providers;
    if ("error" in result.resolved) {
      return yield* new CodeCliError({ detail: result.resolved.error });
    }
    resolvedTargets.push(result.resolved);
  }
  const launches: Array<{
    readonly target: ResolvedProviderModel;
    readonly result: Result.Result<ThreadId, CodeCliError>;
  }> = [];
  for (const target of resolvedTargets) {
    const title = `[${target.providerInstanceId}] ${options.task.slice(0, 56)}`;
    const result = yield* launchTask(options, target, title, options.task).pipe(Effect.result);
    launches.push({ target, result });
  }
  return { providers, launches };
});

export const fetchAgents = Effect.fn("cli.code.fetchAgents")(function* (
  connection: CodeServerConnection,
  rootThreadId: ThreadId,
  delegatedIds: ReadonlyArray<ThreadId>,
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

  const projections = yield* Effect.forEach(
    delegatedIds.filter((threadId) => !entries.has(threadId)),
    (threadId) =>
      connection.rpc[ORCHESTRATION_V2_WS_METHODS.getThreadProjection]({
        threadId,
        fields: ["runs"],
      }).pipe(Effect.option),
    { concurrency: 8 },
  );
  for (const projection of projections) {
    if (Option.isNone(projection)) continue;
    const { thread, runs } = projection.value;
    entries.set(thread.id, {
      threadId: thread.id,
      role: thread.id === rootThreadId ? "root" : "delegated",
      title: thread.title,
      provider: thread.modelSelection.instanceId,
      model: thread.modelSelection.model,
      status: runs.at(-1)?.status ?? "idle",
      branch: thread.branch,
    });
  }

  return [...entries.values()];
});

/** Polls until every delegated agent has finished and returns their last replies. */
export const waitForAgents = Effect.fn("cli.code.waitForAgents")(function* (options: {
  readonly connection: CodeServerConnection;
  readonly rootThreadId: ThreadId;
  readonly delegatedIds: ReadonlyArray<ThreadId>;
  readonly onProgress: (unfinished: ReadonlyArray<AgentListEntry>, total: number) => void;
}) {
  const { connection, rootThreadId } = options;
  for (;;) {
    const delegatedIds = [...options.delegatedIds];
    const entries = yield* fetchAgents(connection, rootThreadId, delegatedIds);
    const missing = delegatedIds.find((id) => !entries.some((entry) => entry.threadId === id));
    if (missing !== undefined) {
      return yield* new CodeCliError({ detail: `Could not check delegated thread ${missing}.` });
    }
    const children = entries.filter((entry) => entry.threadId !== rootThreadId);
    const unfinished = children.filter((entry) => !isAgentFinished(entry.status));
    if (unfinished.length === 0) {
      return yield* Effect.forEach(children, (entry) =>
        loadThread(connection, entry.threadId).pipe(
          Effect.map((projection) => ({
            entry,
            reply: projection.messages.findLast((message) => message.role === "assistant")?.text,
          })),
          Effect.orElseSucceed(() => ({ entry, reply: undefined })),
        ),
      );
    }
    options.onProgress(unfinished, children.length);
    yield* Effect.sleep(Duration.millis(800));
  }
});

export function describeUnfinishedAgents(
  unfinished: ReadonlyArray<AgentListEntry>,
  total: number,
): string {
  const waiting = unfinished.filter((entry) => entry.status === "waiting");
  const note =
    waiting.length > 0
      ? ` (${waiting.map((entry) => entry.provider).join(", ")} waiting for your input: /switch to answer)`
      : "";
  return `Waiting for ${unfinished.length}/${total} delegated agent(s): ${unfinished.map((entry) => entry.provider).join(", ")}${note}`;
}

type TargetMatch<T> = { readonly match: T } | { readonly error: string };

function matchById<T extends { readonly threadId: string }>(
  entries: ReadonlyArray<T>,
  target: string,
): TargetMatch<T> {
  const exact = entries.find((entry) => entry.threadId === target);
  if (exact !== undefined) return { match: exact };
  const [first, second] = entries.filter((entry) => entry.threadId.startsWith(target));
  if (second !== undefined) return { error: `'${target}' matches more than one thread.` };
  return first === undefined ? { error: `No thread matches '${target}'.` } : { match: first };
}

/** `/switch`: "parent", a zero-based index from `/agents`, or a thread id or prefix. */
export function matchAgentTarget<T extends { readonly threadId: string }>(
  entries: ReadonlyArray<T>,
  target: string,
): TargetMatch<T> {
  const byIndex =
    target.toLowerCase() === "parent"
      ? entries[0]
      : /^\d+$/.test(target)
        ? entries[Number(target)]
        : undefined;
  return byIndex === undefined ? matchById(entries, target) : { match: byIndex };
}

/** `/resume`: a one-based index from `/threads`, or a thread id or prefix. */
export const resolveResumeTarget = Effect.fn("cli.code.resolveResumeTarget")(function* (
  connection: CodeServerConnection,
  projectId: ProjectId | undefined,
  listed: ReadonlyArray<ListedThread>,
  target: string,
) {
  const indexed = /^\d+$/.test(target) ? listed[Number(target) - 1] : undefined;
  if (indexed !== undefined) return indexed.threadId;
  const known = matchById(listed, target);
  if ("match" in known) return known.match.threadId;
  const recent = matchById(yield* listThreads(connection, { projectId, limit: 100 }), target);
  // Older threads fall outside the list, so a full id is still tried as given.
  return "match" in recent ? recent.match.threadId : ThreadId.make(target);
});

const runGit = Effect.fn("cli.code.git")(function* (cwd: string, args: ReadonlyArray<string>) {
  const runner = yield* ProcessRunner.ProcessRunner;
  const result = yield* runner.run({ command: "git", args: [...args], cwd }).pipe(Effect.option);
  return Option.isSome(result) && result.value.code === 0 ? result.value.stdout : undefined;
});

export const detectGitBranch = Effect.fn("cli.code.detectGitBranch")(function* (cwd: string) {
  const branch = (yield* runGit(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]))?.trim();
  return branch !== undefined && branch.length > 0 && branch !== "HEAD" ? branch : null;
});

/** Changed files, or undefined outside a git repository. */
export const readGitStatus = Effect.fn("cli.code.readGitStatus")(function* (cwd: string) {
  return (yield* runGit(cwd, ["status", "--short"]))
    ?.split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => ({ code: line.slice(0, 2), path: line.slice(3).trim() }));
});

export const readGitDiffStat = Effect.fn("cli.code.readGitDiffStat")(function* (cwd: string) {
  return (yield* runGit(cwd, ["diff", "--stat"]))?.trim() ?? "";
});
