import * as ConfigProvider from "effect/ConfigProvider";
import { ProviderAdapterRegistryV2 } from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { PlaygroundService, PlaygroundServiceLive } from "./PlaygroundService.ts";
import { GitWorkflowService } from "../git/GitWorkflowService.ts";
import { ManagedProjectFolders } from "../project/ManagedProjectFolders.ts";
import { ThreadLaunchService } from "../orchestration-v2/ThreadLaunchService.ts";
import { ThreadManagementService } from "../orchestration-v2/ThreadManagementService.ts";
import { ProjectService } from "../project/ProjectService.ts";
import { ProviderRegistry } from "../provider/ProviderRegistry.ts";
import migrate from "../persistence/Migrations/166_Playgrounds.ts";

import { assert, it } from "@effect/vitest";
import { ProjectId, RunId, ThreadId } from "@drgloo/contracts/baseSchemas";
import { ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import * as NodeSqliteClient from "@drgloo/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import { runMigrations } from "../persistence/Migrations.ts";
import { complete, handoff, rotation, type Snapshot } from "./rotation.ts";
import { makeStore } from "./store.ts";
import { needsPlaygroundDispatch } from "./ownership.ts";

const initial: Snapshot = {
  room: {
    projectId: ProjectId.make("project"),
    goal: "Verify rounding",
    runtimeMode: "approval-required",
    id: "room",
    version: 1,
    turnsUsed: 1,
    turnLimit: 5,
    status: "running",
    currentSeatId: "1",
    reason: null,
    entries: [],
    workspace: "/checkout",
    seats: ["Builder", "Reviewer"].map((name, i) => ({
      name,
      role: name,
      id: String(i + 1),
      model: "same",
      providerInstanceId: ProviderInstanceId.make("codex"),
      threadId: ThreadId.make("playground:room:" + i),
    })),
  },
  branch: "main",
  next: 0,
  finish: false,
  cursors: {},
  seq: 0,
  condensed: null,
  intent: {
    seat: 0,
    key: "first",
    threadId: ThreadId.make("playground:room:0"),
    through: 0,
    synthesis: false,
    runId: RunId.make("run"),
  },
};

it("rotates identical models by seat and consumes each correlated outcome once", () => {
  const reviewed = complete(initial, null);
  assert.equal(rotation(reviewed).seat.name, "Reviewer");
  assert.strictEqual(complete(reviewed, null), reviewed);
  assert.equal(rotation({ ...reviewed, finish: true }).index, 0);
  assert.equal(rotation({ ...reviewed, room: { ...reviewed.room, turnsUsed: 4 } }).synthesis, true);
  assert.equal(
    complete({ ...initial, room: { ...initial.room, turnsUsed: 5 } }, "Failed").room.status,
    "exhausted",
  );
  assert.equal(
    complete({ ...initial, room: { ...initial.room, status: "stopping" } }, null).room.status,
    "stopped",
  );
});

it("keeps the active seat's mid-turn guidance, skips consumed and self messages and bounds handoff bytes", () => {
  const next = { ...complete(initial, null), next: 0, cursors: { "1": 1 } };
  const message = { seatId: "2", createdAt: "now", text: "old reply", seq: 1 };
  const prompt = handoff(next, [
    message,
    { ...message, seq: 2, seatId: null, text: "new guidance" },
    { ...message, seq: 3, seatId: "1", text: "own reply" },
  ]);
  assert.include(prompt!, "new guidance");
  assert.notInclude(prompt!, "old reply");
  assert.notInclude(prompt!, "own reply");
  assert.isNull(handoff(next, [{ ...message, seq: 4, text: "🎧".repeat(25000) }]));
});

it("protects owned dispatches and leaves approval responses and ordinary threads available", () => {
  for (const action of [
    "thread.workspace.move",
    "message.dispatch",
    "delegated_task.request",
    "thread.archive",
    "queue.resume",
  ]) {
    assert.isTrue(needsPlaygroundDispatch("playground:room:1", action));
    assert.isFalse(needsPlaygroundDispatch("other", action));
  }
  assert.isFalse(needsPlaygroundDispatch("playground:room:1", "runtime-request.respond"));
});

it.layer(NodeSqliteClient.layer({ filename: ":memory:" }))("Playground persistence", (it) => {
  it.effect(
    "upgrades a pre-Playground DB and retains dispatch state and ordered public entries",
    () =>
      Effect.gen(function* () {
        yield* runMigrations({ toMigrationInclusive: 165 });
        yield* runMigrations();
        const store = yield* makeStore;
        yield* store.save(initial);
        const guided = yield* store.append(initial, null, "guide");
        yield* store.save(yield* store.append(guided, "1", "response"));
        const recovered = yield* makeStore;
        assert.deepEqual((yield* recovered.read("room")).intent, initial.intent);
        assert.deepEqual(
          (yield* recovered.entries("room", 1)).map((e) => [e.seq, e.seatId, e.text]),
          [[2, "1", "response"]],
        );
      }),
  );
});

it.effect(
  "resumes an acknowledged turn after restart, without redispatching or sharing private activity",
  () =>
    Effect.gen(function* () {
      yield* migrate;
      const store = yield* makeStore;
      yield* store.save({
        ...initial,
        room: { ...initial.room, status: "pausing" },
        intent: { ...initial.intent!, runId: null },
      });
      const run = { id: "run", status: "completed", userMessageId: "first", activeAttemptId: null };
      const services = Layer.mergeAll(
        Layer.mock(GitWorkflowService)({}),
        Layer.mock(ManagedProjectFolders)({ namedProjectsRoot: "/projects" }),
        Layer.mock(ProjectService)({}),
        Layer.mock(ProviderRegistry)({}),
        Layer.mock(ProviderAdapterRegistryV2)({}),
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({ TEMPO_DISABLE_PLAYGROUND_STARTS: "true" }),
        ),
        Layer.mock(ThreadLaunchService)({}),
        Layer.mock(ThreadManagementService)({
          getThreadShell: () => Effect.succeed({} as never),
          getThreadRecords: () =>
            Effect.succeed({
              runs: [run],
              messages: [],
              providerTurns: [],
              turnItems: [
                { type: "reasoning", runId: "run", text: "private" },
                {
                  type: "assistant_message",
                  runId: "run",
                  id: "answer",
                  text: "public",
                  ordinal: 2,
                },
              ],
            } as never),
          waitForThread: () => Effect.succeed({ run, timedOut: false } as never),
        }),
      );
      yield* Effect.gen(function* () {
        const rooms = yield* PlaygroundService;
        const blocked = yield* Effect.flip(
          rooms.execute({
            action: "create",
            projectId: initial.room.projectId,
            seats: initial.room.seats,
            goal: "New work",
            runtimeMode: "approval-required",
            turnLimit: 5,
            requestId: "new",
          }),
        );
        assert.include(blocked.message, "disabled");
        const final = yield* rooms.changes.pipe(
          Stream.mapEffect(() => rooms.execute({ action: "get", roomId: "room" })),
          Stream.filter((r) => r.rooms[0]?.status === "paused"),
          Stream.runHead,
        );
        const room = Option.getOrThrow(final).rooms[0]!;
        assert.equal(room.turnsUsed, 2);
        assert.deepEqual(
          room.entries.map((e) => e.text),
          ["public"],
        );
        const guidance = {
          action: "guide",
          roomId: room.id,
          version: room.version,
          requestId: "other-client",
          text: "Verify rounding",
        } as const;
        const updated = yield* rooms.execute(guidance);
        assert.deepEqual(yield* rooms.execute(guidance), updated);
        const stale = yield* Effect.flip(
          rooms.execute({
            action: "resume",
            roomId: room.id,
            version: room.version,
            requestId: "offline-resume",
          }),
        );
        assert.include(stale.message, "Refresh");
        const refreshed = yield* rooms.execute({
          action: "get",
          roomId: room.id,
          after: room.entries[0]!.seq,
        });
        const latest = refreshed.rooms[0]!;
        assert.equal(latest.status, "paused");
        assert.equal(latest.turnsUsed, room.turnsUsed);
        assert.equal(latest.version, updated.rooms[0]!.version);
        assert.deepEqual(
          latest.entries.map((entry) => entry.text),
          [guidance.text],
        );
        const replay = yield* rooms.execute({
          action: "stop",
          roomId: room.id,
          version: room.version,
          requestId: "stop",
        });
        const duplicate = yield* rooms.execute({
          action: "stop",
          roomId: room.id,
          version: room.version,
          requestId: "stop",
        });
        assert.deepEqual(duplicate, replay);
      }).pipe(Effect.provide(PlaygroundServiceLive.pipe(Layer.provide(services))));
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
);
