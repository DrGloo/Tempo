import { EventId } from "@drgloo/contracts/baseSchemas";
import { ProjectId } from "@drgloo/contracts/baseSchemas";
import { RunId } from "@drgloo/contracts/baseSchemas";
import { type OrchestrationProjectShell } from "@drgloo/contracts/orchestrationProject";
import { type OrchestrationV2DomainEvent } from "@drgloo/contracts/orchestrationV2";
import { type OrchestrationV2Run } from "@drgloo/contracts/orchestrationV2";
import { type OrchestrationV2ThreadShell } from "@drgloo/contracts/orchestrationV2";
import * as Option from "effect/Option";
import * as TestClock from "effect/testing/TestClock";
import * as GitWorkflowService from "../git/GitWorkflowService.ts";
import * as VcsStatusBroadcaster from "../vcs/VcsStatusBroadcaster.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProjectStore from "./ProjectStore.ts";
import { assert, it } from "@effect/vitest";
import { ThreadId } from "@drgloo/contracts/baseSchemas";
import type { OrchestrationV2ServerCommand } from "@drgloo/contracts/orchestrationV2";
import * as Quiescence from "@drgloo/shared/Quiescence";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as EventSink from "./EventSink.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";
import * as WorktreeBranchSync from "./WorktreeBranchSync.ts";
import { makeThread, threadCreatedEvent } from "../../testkit/PersistenceFixtures.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";

it.effect(
  "reconciles shared worktree branches without changing root checkouts or detached HEADs",
  () =>
    Effect.gen(function* () {
      const reconciled = yield* Deferred.make<void>();
      const quiescence = Quiescence.makeController();
      const commands: OrchestrationV2ServerCommand[] = [];
      let linkResolutions = 0;
      const now = yield* DateTime.now;

      const databaseLayer = SqlitePersistence.layerMemory;
      const baseRuntime = ProviderReplayHarness.layerWithRegistry(
        { name: "worktree-branch-sync" },
        ProviderAdapterRegistry.layerFromAdapters([]),
        { databaseLayer, runEffectWorker: false },
      );
      const decoratedThreads = Layer.effect(
        ThreadManagement.ThreadManagementService,
        Effect.gen(function* () {
          const threads = yield* ThreadManagement.ThreadManagementService;
          return ThreadManagement.ThreadManagementService.of({
            ...threads,
            dispatch: (command) =>
              Effect.gen(function* () {
                commands.push(command);
                if (
                  command.type === "thread.metadata.update" &&
                  command.threadId === ThreadId.make("generated")
                ) {
                  return yield* new Orchestrator.OrchestratorDispatchError({
                    commandId: command.commandId,
                    commandType: command.type,
                    cause: "Thread moved before branch metadata could be applied.",
                  });
                }
                return { sequence: commands.length, storedEvents: [] };
              }),
          });
        }),
      ).pipe(Layer.provide(baseRuntime));

      const layer = Layer.mergeAll(
        baseRuntime,
        decoratedThreads,
        Layer.succeed(Quiescence.Quiescence, quiescence.tracker),
        FileSystem.layerNoop({
          // The link is retargeted to /worktree after the first event resolves it.
          realPath: (path) =>
            Effect.succeed(
              path === "/link/worktree"
                ? linkResolutions++ === 0
                  ? "/elsewhere"
                  : "/worktree"
                : path,
            ),
        }),
      );

      yield* Effect.gen(function* () {
        const sink = yield* EventSink.EventSinkV2;
        const seeded = [
          makeThread(ThreadId.make("generated"), now, {
            branch: "tempo/unify-converter-branches",
            worktreePath: "/worktree",
            updatedAt: DateTime.add(now, { minutes: 1 }),
          }),
          makeThread(ThreadId.make("shared"), now, {
            branch: "tempo/bfc349ae",
            worktreePath: "/link/worktree",
          }),
          makeThread(ThreadId.make("current"), now, {
            branch: "union",
            worktreePath: "/worktree",
          }),
          makeThread(ThreadId.make("root"), now, {
            branch: "main",
            worktreePath: null,
          }),
          makeThread(ThreadId.make("other"), now, {
            branch: "feature",
            worktreePath: "/other",
          }),
          makeThread(ThreadId.make("archived"), now, {
            branch: "tempo/bfc349ae",
            worktreePath: "/worktree",
            archivedAt: now,
          }),
        ];
        yield* sink.write({
          events: seeded.map((thread) => threadCreatedEvent(`seed:${thread.id}`, thread, now)),
        });

        yield* Layer.build(
          WorktreeBranchSync.layerWith({
            currentBranch: () => Effect.succeed("union"),
            branchChanges: Stream.fromIterable([null, "tempo/bfc349ae", "union"]).pipe(
              Stream.map((refName) => ({ cwd: "/worktree", refName })),
              Stream.ensuring(Deferred.succeed(reconciled, undefined)),
            ),
          }),
        );
        yield* Deferred.await(reconciled);
        yield* quiescence.awaitIdle;
        assert.deepEqual(
          commands.map((command) => {
            assert.equal(command.type, "thread.metadata.update");
            if (command.type !== "thread.metadata.update") throw new Error("Unexpected command");
            return [
              command.threadId,
              command.branch,
              command.expectedBranch,
              command.expectedWorktreePath,
            ];
          }),
          [
            ["shared", "union", "tempo/bfc349ae", "/link/worktree"],
            ["generated", "union", "tempo/unify-converter-branches", "/worktree"],
            ["archived", "union", "tempo/bfc349ae", "/worktree"],
          ],
        );
      }).pipe(Effect.provide(layer));
    }),
);

const projectId = ProjectId.make("project-folder");
const runEnded = (threadId: string, runId: string): OrchestrationV2DomainEvent =>
  ({
    type: "run.updated",
    id: EventId.make(`event:${runId}`),
    threadId: ThreadId.make(threadId),
    occurredAt: DateTime.makeUnsafe("2026-11-25T00:00:00.000Z"),
    payload: { id: RunId.make(runId), status: "completed" } as OrchestrationV2Run,
  }) as OrchestrationV2DomainEvent;

it.effect(
  "a project-folder thread adopts the folder's branch when its turn ends, others keep theirs",
  () => {
    const drained = Deferred.makeUnsafe<void>();
    const commands: OrchestrationV2ServerCommand[] = [];
    const shells = new Map(
      [
        { id: "checked-out", branch: "feature/A", worktreePath: null, activeRunId: null },
        { id: "busy", branch: "feature/A", worktreePath: null, activeRunId: "newer-run" },
        { id: "worktree", branch: "feature/A", worktreePath: "/worktree", activeRunId: null },
        { id: "unchanged", branch: "feature/B", worktreePath: null, activeRunId: null },
      ].map((shell) => [
        shell.id,
        {
          ...shell,
          id: ThreadId.make(shell.id),
          projectId,
          activeRunId: shell.activeRunId === null ? null : RunId.make(shell.activeRunId),
        } as OrchestrationV2ThreadShell,
      ]),
    );
    return Effect.gen(function* () {
      yield* Layer.build(WorktreeBranchSync.layer);
      // Bounded, so a layer that never reads run events fails instead of hanging the suite.
      const waiting = yield* Deferred.await(drained).pipe(
        Effect.timeoutOption("1 second"),
        Effect.forkChild,
      );
      yield* TestClock.adjust("1 second");
      assert.isTrue(Option.isSome(yield* Fiber.join(waiting)), "run events were never read");
      assert.deepEqual(
        commands.map((command) => {
          if (command.type !== "thread.metadata.update") throw new Error("Unexpected command");
          return [
            command.threadId,
            command.branch,
            command.expectedBranch,
            command.expectedWorktreePath,
          ];
        }),
        [["checked-out", "feature/B", "feature/A", null]],
      );
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          FileSystem.layerNoop({}),
          Layer.mock(ProjectionStore.ProjectionStoreV2)({}),
          Layer.mock(VcsStatusBroadcaster.VcsStatusBroadcaster)({
            streamBranchChanges: Stream.empty,
          }),
          Layer.mock(GitWorkflowService.GitWorkflowService)({
            currentBranch: (cwd) => Effect.succeed(cwd === "/project" ? "feature/B" : null),
          }),
          Layer.mock(ProjectStore.ProjectStoreV2)({
            getShell: () =>
              Effect.succeedSome({ workspaceRoot: "/project" } as OrchestrationProjectShell),
          }),
          Layer.mock(ThreadManagement.ThreadManagementService)({
            streamDomainEvents: Stream.fromIterable([
              runEnded("checked-out", "run-1"),
              runEnded("busy", "run-2"),
              runEnded("worktree", "run-3"),
              runEnded("unchanged", "run-4"),
            ]).pipe(Stream.ensuring(Deferred.succeed(drained, undefined))),
            getThreadShell: (threadId) => Effect.succeed(shells.get(threadId) ?? null),
            dispatch: (command) =>
              Effect.sync(() => {
                commands.push(command);
                return { sequence: commands.length, storedEvents: [] };
              }),
          }),
        ),
      ),
    );
  },
);
