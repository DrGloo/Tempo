import { CommandId, MessageId, ThreadId, type RunId } from "@drgloo/contracts/baseSchemas";
import {
  supportsPlaygroundMode,
  PlaygroundError,
  type PlaygroundCommand,
  type PlaygroundResult,
  type PlaygroundRoom,
} from "@drgloo/contracts/playground";
import { isProviderAvailable } from "@drgloo/contracts/server";
import {
  SUBAGENT_RESULT_TURN_ITEM_TYPES,
  subagentResultForRun,
} from "@drgloo/provider-core/server/subagentProjection";
import { ProviderAdapterRegistryV2 } from "../orchestration-v2/ProviderAdapterRegistry.ts";
import { withWorkspaceModels } from "../provider/workspaceModels.ts";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";
import * as Semaphore from "effect/Semaphore";
import { GitWorkflowService } from "../git/GitWorkflowService.ts";
import { ThreadLaunchService } from "../orchestration-v2/ThreadLaunchService.ts";
import { ThreadManagementService } from "../orchestration-v2/ThreadManagementService.ts";
import { ManagedProjectFolders } from "../project/ManagedProjectFolders.ts";
import { ProjectService } from "../project/ProjectService.ts";
import { ProviderRegistry } from "../provider/ProviderRegistry.ts";
import { PlaygroundDispatch } from "./ownership.ts";
import { complete, handoff, rotation, type Snapshot } from "./rotation.ts";
import { makeStore } from "./store.ts";

export class PlaygroundService extends Context.Service<
  PlaygroundService,
  {
    readonly changes: Stream.Stream<string>;
    readonly execute: (
      input: PlaygroundCommand,
    ) => Effect.Effect<PlaygroundResult, PlaygroundError>;
  }
>()("tempo/PlaygroundService") {}

const fail = (message: string) => new PlaygroundError({ message });
const reason = (cause: unknown) =>
  cause instanceof Error ? cause.message : "Playground operation failed.";
const ended = (room: PlaygroundRoom) => ["completed", "stopped", "exhausted"].includes(room.status);
const overflow = "Approve a shorter handoff covering entries through ";

const make = Effect.gen(function* () {
  const { sql, read, save, append, entries, decode } = yield* makeStore;
  const projects = yield* ProjectService;
  const folders = yield* ManagedProjectFolders;
  const git = yield* GitWorkflowService;
  const providers = yield* ProviderRegistry;
  const adapters = yield* ProviderAdapterRegistryV2;
  const startsDisabled = yield* Config.Boolean("TEMPO_DISABLE_PLAYGROUND_STARTS").pipe(
    Config.withDefault(false),
    Effect.orDie,
  );
  const launches = yield* ThreadLaunchService;
  const threads = yield* ThreadManagementService;
  const scope = yield* Effect.scope;
  const events = yield* PubSub.sliding<string>(256);
  const changes = Stream.unwrap(
    Effect.gen(function* () {
      const subscription = yield* PubSub.subscribe(events);
      return Stream.concat(Stream.make(""), Stream.fromSubscription(subscription));
    }),
  );
  const gate = yield* Semaphore.make(1);
  const atomic = <A extends Snapshot, E>(work: Effect.Effect<A, E>) =>
    gate
      .withPermits(1)(sql.withTransaction(work))
      .pipe(Effect.tap((s) => PubSub.publish(events, s.room.id)));
  const validate = Effect.fn("Playground.validate")(function* (
    config: Pick<PlaygroundRoom, "runtimeMode" | "projectId"> & {
      seats: readonly Pick<PlaygroundRoom["seats"][number], "providerInstanceId" | "model">[];
    },
  ) {
    const project = yield* projects.getById(config.projectId);
    if (Option.isNone(project)) return yield* fail("Project unavailable.");
    if (yield* folders.isScratchProject(config.projectId))
      return yield* fail("Choose a project with a shared checkout.");
    const workspace = project.value.workspaceRoot;
    const catalog = withWorkspaceModels(yield* providers.getProviders, workspace);
    const registered = yield* adapters.list();
    const checked = new Set<string>();
    for (const seat of config.seats) {
      const p = catalog.find((provider) => provider.instanceId === seat.providerInstanceId);
      if (
        !p?.enabled ||
        !p.installed ||
        !registered.includes(p.instanceId) ||
        !isProviderAvailable(p) ||
        p.auth.status === "unauthenticated" ||
        p.status === "error" ||
        p.status === "disabled" ||
        !p.models.some((m) => m.slug === seat.model || m.aliases?.includes(seat.model))
      )
        return yield* fail(
          "Unavailable Playground model: " + seat.providerInstanceId + " / " + seat.model,
        );
      if (checked.has(p.instanceId)) continue;
      checked.add(p.instanceId);
      if (
        !(yield* threads.isProviderInstanceEnabledForProject({
          projectId: config.projectId,
          instanceId: p.instanceId,
        }))
      )
        return yield* fail("Provider disabled for this project: " + p.instanceId);
      if (adapters.getMetadata) {
        const metadata = yield* adapters.getMetadata(p.instanceId);
        const { turns } = metadata.capabilities;
        if (!metadata.enabled || !turns.supportsInterrupt || !turns.emitsTurnCompleted)
          return yield* fail(
            "Playground requires interruptible turns with completion events: " + p.instanceId,
          );
      }
      const limits = yield* providers.runtimeModeLimits({
        instanceId: p.instanceId,
        scanCwd: workspace,
      });
      if (
        !supportsPlaygroundMode(p.supportedRuntimeModes, config.runtimeMode) ||
        limits.some((limit) => limit.mode === config.runtimeMode)
      )
        return yield* fail("Unsupported permission mode for " + p.instanceId);
    }
    return { workspace, branch: yield* git.currentBranch(workspace) };
  });

  const update = <E>(id: string, change: (s: Snapshot) => Effect.Effect<Snapshot, E>) =>
    atomic(
      Effect.gen(function* () {
        const state = yield* read(id);
        const next = yield* change(state);
        return next === state ? state : yield* save(next);
      }),
    );
  const pause = (state: Snapshot, message: string): Snapshot => ({
    ...state,
    room: { ...state.room, status: "paused", reason: message },
  });

  const start = Effect.fn("Playground.start")(function* (state: Snapshot, prompt: string) {
    const { room, intent } = state;
    if (!intent) return yield* fail("Missing dispatch.");
    const seat = room.seats[intent.seat]!;
    const { threadId, key } = intent;
    const messageId = MessageId.make(key);
    const common = {
      projectId: room.projectId,
      threadId,
      commandId: CommandId.make(key),
      createdBy: "system",
      creationSource: "server",
    } as const;
    const message = { messageId, text: prompt, attachments: [] };
    if (seat.threadId) {
      const sent = yield* threads.sendToThread({ ...common, ...message, mode: "queue" });
      return sent.run.id;
    }
    const launched = yield* launches.launch({
      ...common,
      title: "Playground · " + seat.name,
      titleRenamed: true,
      modelSelection: { instanceId: seat.providerInstanceId, model: seat.model },
      runtimeMode: room.runtimeMode,
      interactionMode: "default",
      workspaceStrategy: { type: "root" },
      initialMessage: message,
    });
    const run = launched.projection.runs.find((r) => r.userMessageId === messageId);
    if (!run) return yield* fail("Missing Playground launch receipt.");
    return run.id;
  });

  const bind = (id: string, key: string, runId: RunId) =>
    update(id, (s) => {
      const { intent, room } = s;
      if (intent?.key !== key || intent.runId) return Effect.succeed(s);
      return Effect.succeed({
        ...s,
        intent: { ...intent, runId },
        room: {
          ...room,
          turnsUsed: room.turnsUsed + 1,
          seats: room.seats.map((seat, i) =>
            i === intent.seat ? { ...seat, threadId: intent.threadId } : seat,
          ),
        },
      });
    });

  const reconcile = Effect.fn("Playground.reconcile")(function* (state: Snapshot) {
    const { intent, room } = state;
    if (!intent || intent.runId) return;
    const shell = yield* threads.getThreadShell(intent.threadId);
    const run = shell
      ? (yield* threads.getThreadRecords(intent.threadId, ["runs"])).runs.find(
          (r) => r.userMessageId === intent.key,
        )
      : undefined;
    if (run) {
      yield* bind(room.id, intent.key, run.id);
      return;
    }
    return yield* fail("Could not confirm delivery. No duplicate turn was sent.");
  });

  const settle = Effect.fn("Playground.settle")(function* (state: Snapshot) {
    const { intent, room } = state;
    if (!intent?.runId) return;
    const { threadId, runId } = intent;
    const target = { threadId, runId, projectId: room.projectId };
    if (room.status === "stopping")
      yield* threads.interruptThread({
        ...target,
        commandId: CommandId.make(intent.key + ":stop"),
        reason: "Playground stopped",
        followRestart: true,
      });
    const wait = yield* threads.waitForThread({
      ...target,
      untilDelegatedWorkSettled: true,
      timeoutMs: 3000,
    });
    if (wait.timedOut) {
      const pending = (yield* threads.getThreadRecords(threadId, ["runtimeRequests"], {
        runtimeRequestStatuses: ["pending"],
      })).runtimeRequests;
      const blocked = pending.some((r) => r.responseCapability.type === "live");
      if (blocked !== (room.status === "needs-input"))
        yield* update(room.id, (s) => {
          if (!["running", "needs-input", "synthesizing"].includes(s.room.status))
            return Effect.succeed(s);
          return Effect.succeed<Snapshot>({
            ...s,
            room: {
              ...s.room,
              status: blocked ? "needs-input" : intent.synthesis ? "synthesizing" : "running",
              reason: blocked ? "Open " + room.seats[intent.seat]!.name + " to respond." : null,
            },
          });
        });
      return;
    }
    const run = wait.run;
    if (!run || run.id !== runId) return yield* fail("Unable to match the active run.");
    let reply = "";
    if (run.status === "completed") {
      const records = yield* threads.getThreadRecords(
        threadId,
        ["messages", "turnItems", "providerTurns"],
        {
          messageRoles: ["assistant"],
          messageRunIds: [runId],
          turnItemRunId: runId,
          turnItemTypes: SUBAGENT_RESULT_TURN_ITEM_TYPES,
          providerTurnAttemptIds: run.activeAttemptId === null ? [] : [run.activeAttemptId],
        },
      );
      const result = subagentResultForRun(records, run);
      if (result.messageId !== null || result.turnItemId !== null) reply = result.text.trim();
    }
    yield* update(room.id, (s) =>
      Effect.gen(function* () {
        if (s.intent?.runId !== runId) return s;
        const recorded = reply ? yield* append(s, room.currentSeatId, reply) : s;
        return complete(
          recorded,
          reply
            ? null
            : run.status === "completed"
              ? "No public reply received."
              : "Participant run " + run.status + ".",
        );
      }),
    );
  });

  const advance = Effect.fn("Playground.advance")(function* (id: string) {
    while (true) {
      const state = yield* read(id);
      const { room, intent } = state;
      if (ended(room) || room.status === "paused") return;
      if (intent) {
        if (intent.runId) yield* settle(state);
        else yield* reconcile(state);
        continue;
      }
      const { workspace, branch } = yield* validate(room);
      if (workspace !== room.workspace || branch !== state.branch)
        return yield* fail("The checkout changed. Restore the original workspace before resuming.");
      const { index, synthesis, seat } = rotation(state);
      const after = Math.max(state.cursors[seat.id] ?? 0, state.condensed?.through ?? 0);
      const history = yield* entries(id, after, 501);
      const prompt = history.length > 500 ? null : handoff(state, history);
      const key = "playground:" + id + ":" + room.turnsUsed;
      const threadId = seat.threadId ?? ThreadId.make("playground:" + id + ":" + seat.id);
      const reserved = yield* update(id, (s) => {
        if (s.room.version !== room.version) return Effect.succeed(s);
        if (!prompt) return Effect.succeed(pause(s, overflow + s.seq + "."));
        return Effect.succeed<Snapshot>({
          ...s,
          intent: { threadId, key, seat: index, through: s.seq, synthesis, runId: null },
          room: {
            ...room,
            status: synthesis ? "synthesizing" : "running",
            currentSeatId: seat.id,
            reason: null,
          },
        });
      });
      if (!prompt || reserved.intent?.key !== key) continue;
      const runId = yield* start(reserved, prompt).pipe(
        Effect.provideService(PlaygroundDispatch, threadId),
      );
      yield* bind(id, key, runId);
    }
  });

  const workers = new Map<string, { lock: Semaphore.Semaphore; users: number }>();
  const wake = (id: string) => {
    const worker = workers.get(id) ?? { lock: Semaphore.makeUnsafe(1), users: 0 };
    worker.users++;
    workers.set(id, worker);
    return worker.lock
      .withPermits(1)(
        advance(id).pipe(
          Effect.catch((error) =>
            update(id, (s) => Effect.succeed(ended(s.room) ? s : pause(s, reason(error)))),
          ),
          Effect.catchCause((cause) =>
            Effect.logError("Playground recovery failed", { id, cause }),
          ),
        ),
      )
      .pipe(
        Effect.ensuring(
          Effect.sync(() => {
            if (--worker.users === 0) workers.delete(id);
          }),
        ),
        Effect.forkIn(scope),
        Effect.asVoid,
      );
  };

  const mutate = Effect.fn("Playground.mutate")(function* (
    input: Exclude<PlaygroundCommand, { action: "list" | "get" }>,
    checkout: { workspace: string; branch: string | null } | undefined,
  ) {
    const existing = yield* sql<{
      room_id: string;
    }>`SELECT room_id FROM playground_requests WHERE id=${input.requestId}`;
    if (existing[0]) return yield* read(existing[0].room_id);
    let state: Snapshot;
    if (input.action === "create") {
      if (startsDisabled) return yield* fail("New Playground rooms are disabled on this server.");
      if (
        input.turnLimit < input.seats.length + 1 ||
        !input.goal.trim() ||
        input.seats.some((s) => !s.name.trim() || !s.role.trim()) ||
        new Set(input.seats.map((s) => s.name.trim().toLowerCase())).size !== input.seats.length
      )
        return yield* fail(
          "Provide a goal, unique participant names, roles and room for one round plus synthesis.",
        );
      if (!checkout) return yield* fail("Choose a valid workspace.");
      const { workspace, branch } = checkout;
      const room: PlaygroundRoom = {
        id: crypto.randomUUID(),
        version: 0,
        workspace,
        projectId: input.projectId,
        runtimeMode: input.runtimeMode,
        goal: input.goal,
        turnLimit: input.turnLimit,
        turnsUsed: 0,
        entries: [],
        currentSeatId: null,
        reason: null,
        status: "running",
        seats: input.seats.map((seat, i) => ({ ...seat, id: String(i + 1), threadId: null })),
      };
      state = {
        room,
        branch,
        next: 0,
        finish: false,
        cursors: {},
        seq: 0,
        condensed: null,
        intent: null,
      };
    } else {
      state = yield* read(input.roomId);
      const { room, intent } = state;
      if (input.action !== "stop" && input.version !== room.version)
        return yield* fail("Playground changed. Refresh and try again.");
      if (input.action === "stop") {
        if (ended(room) || room.status === "stopping") return state;
        state = {
          ...state,
          room: { ...room, status: intent ? "stopping" : "stopped", reason: null },
        };
      } else {
        if (ended(room) || room.status === "stopping") return yield* fail("Playground is closed.");
        switch (input.action) {
          case "pause":
            if (room.status === "paused") return state;
            state = { ...state, room: { ...room, status: intent ? "pausing" : "paused" } };
            break;
          case "guide":
            if (!input.text?.trim() || intent?.synthesis)
              return yield* fail("Guidance requires a message and a remaining turn.");
            state = yield* append(state, null, input.text);
            break;
          case "finish":
            if (intent?.synthesis) return state;
            state = { ...state, finish: true, room: { ...room, status: "running", reason: null } };
            break;
          case "resume":
            if (!["paused", "pausing"].includes(room.status))
              return yield* fail("Playground is not paused.");
            state = {
              ...state,
              room: {
                ...room,
                status: intent?.synthesis ? "synthesizing" : "running",
                reason: null,
              },
            };
            break;
          case "condense":
            if (!room.reason?.startsWith(overflow) || !input.text?.trim())
              return yield* fail("A condensed handoff is not available.");
            state = {
              ...state,
              condensed: { text: input.text, through: state.seq },
              room: { ...room, status: "running", reason: null },
            };
            break;
        }
      }
    }
    const saved = yield* save(state);
    yield* sql`INSERT INTO playground_requests(id,room_id) VALUES (${input.requestId},${saved.room.id})`;
    return saved;
  });
  const execute = Effect.fn("PlaygroundService.execute")(
    function* (input: PlaygroundCommand) {
      if (input.action === "list") {
        const rows = yield* sql<{
          snapshot: string;
        }>`SELECT snapshot FROM playground_rooms ORDER BY rowid DESC`;
        const rooms = yield* Effect.forEach(rows, (r) =>
          decode(r.snapshot).pipe(Effect.map((s) => s.room)),
        );
        return { rooms };
      }
      const checkout =
        input.action === "create" && !startsDisabled ? yield* validate(input) : undefined;
      const { room } =
        input.action === "get" ? yield* read(input.roomId) : yield* atomic(mutate(input, checkout));
      if (
        input.action !== "get" &&
        input.action !== "guide" &&
        input.action !== "pause" &&
        !ended(room)
      )
        yield* wake(room.id);
      const history = yield* entries(room.id, input.action === "get" ? input.after : 0);
      return { rooms: [{ ...room, entries: history }] };
    },
    Effect.mapError((cause) => (cause instanceof PlaygroundError ? cause : fail(reason(cause)))),
  );

  const active = yield* sql<{ id: string }>`SELECT id FROM playground_rooms WHERE active=1`;
  yield* Effect.forEach(active, (r) => wake(r.id), { discard: true });
  return PlaygroundService.of({ execute, changes });
});
export const PlaygroundServiceLive = Layer.effect(PlaygroundService, make);
