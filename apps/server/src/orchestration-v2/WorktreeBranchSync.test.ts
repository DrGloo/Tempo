import { assert, it } from "@effect/vitest";
import {
  EventId,
  ProjectId,
  RunId,
  ThreadId,
  type OrchestrationProjectShell,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2Run,
  type OrchestrationV2ThreadShell,
  type OrchestrationV2ServerCommand,
} from "@drgloo/contracts";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Stream from "effect/Stream";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as TestClock from "effect/testing/TestClock";

import * as GitWorkflowService from "../git/GitWorkflowService.ts";
import * as VcsStatusBroadcaster from "../vcs/VcsStatusBroadcaster.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectStore from "./ProjectStore.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";
import * as WorktreeBranchSync from "./WorktreeBranchSync.ts";

it.effect.each([false, true])(
  "reconciles shared worktree branches without changing root checkouts or detached HEADs, conflict=%s",
  (conflict) => {
    const reconciled = Deferred.makeUnsafe<void>();
    const commands: OrchestrationV2ServerCommand[] = [];
    const thread = (id: string, branch: string, worktreePath: string | null) =>
      ({ id: ThreadId.make(id), branch, worktreePath }) as OrchestrationV2ThreadShell;
    const snapshot = {
      schemaVersion: 2,
      snapshotSequence: 0,
      threads: [
        thread("generated", "tempo/unify-converter-branches", "/worktree"),
        thread("shared", "tempo/bfc349ae", "/link/worktree"),
        thread("current", "union", "/worktree"),
        thread("root", "main", null),
        thread("other", "feature", "/other"),
      ],
      archivedThreads: [thread("archived", "tempo/bfc349ae", "/worktree")],
    };
    return Effect.gen(function* () {
      yield* Layer.build(WorktreeBranchSync.layer);
      yield* Deferred.await(reconciled);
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
          ["generated", "union", "tempo/unify-converter-branches", "/worktree"],
          ["shared", "union", "tempo/bfc349ae", "/link/worktree"],
          ["archived", "union", "tempo/bfc349ae", "/worktree"],
        ],
      );
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          FileSystem.layerNoop({
            realPath: (path) => Effect.succeed(path === "/link/worktree" ? "/worktree" : path),
          }),
          Layer.mock(ProjectionStore.ProjectionStoreV2)({
            getThreadWorktreePaths: () =>
              Effect.succeed(
                [...snapshot.threads, ...snapshot.archivedThreads].flatMap((thread) =>
                  thread.worktreePath === null
                    ? []
                    : [{ threadId: thread.id, worktreePath: thread.worktreePath }],
                ),
              ),
          }),
          Layer.mock(VcsStatusBroadcaster.VcsStatusBroadcaster)({
            streamBranchChanges: Stream.fromIterable([null, "tempo/bfc349ae", "union"]).pipe(
              Stream.map((refName) => ({
                cwd: "/worktree",
                refName,
              })),
              Stream.ensuring(Deferred.succeed(reconciled, undefined)),
            ),
          }),
          Layer.mock(GitWorkflowService.GitWorkflowService)({
            currentBranch: () => Effect.succeed("union"),
          }),
          Layer.mock(ProjectStore.ProjectStoreV2)({}),
          Layer.mock(ThreadManagement.ThreadManagementService)({
            streamDomainEvents: Stream.empty,
            getShellSnapshot: () => Effect.succeed(snapshot),
            dispatch: (command) =>
              Effect.gen(function* () {
                commands.push(command);
                if (
                  command.type === "thread.metadata.update" &&
                  command.threadId === ThreadId.make("generated") &&
                  conflict
                ) {
                  return yield* new Orchestrator.OrchestratorDispatchError({
                    commandId: command.commandId,
                    commandType: command.type,
                    cause: "Thread moved before branch metadata could be applied.",
                  });
                }
                return { sequence: commands.length, storedEvents: [] };
              }),
          }),
        ),
      ),
    );
  },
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
