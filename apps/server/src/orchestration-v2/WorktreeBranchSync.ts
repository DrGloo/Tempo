import { CommandId } from "@drgloo/contracts/baseSchemas";
import { type OrchestrationV2DomainEvent } from "@drgloo/contracts/orchestrationV2";
import { randomUuidV4 } from "@drgloo/provider-core/server/randomUuid";
import * as KeyedLock from "@drgloo/shared/KeyedLock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import * as GitWorkflowService from "../git/GitWorkflowService.ts";
import { forkParked } from "../serverActivation.ts";
import * as VcsStatusBroadcaster from "../vcs/VcsStatusBroadcaster.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProjectStore from "./ProjectStore.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";

export interface WorktreeBranchSyncDependencies {
  readonly currentBranch: GitWorkflowService.GitWorkflowService["Service"]["currentBranch"];
  readonly branchChanges: Stream.Stream<{ readonly cwd: string; readonly refName: string | null }>;
}

const makeReconcileWith = Effect.fn("WorktreeBranchSync.makeReconcileWith")(function* (
  currentBranch: WorktreeBranchSyncDependencies["currentBranch"],
) {
  const threads = yield* ThreadManagement.ThreadManagementService;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const fs = yield* FileSystem.FileSystem;
  const opts = { concurrency: 16 };
  return Effect.fn("WorktreeBranchSync.reconcile")(function* (input: {
    readonly cwd: string;
    readonly refName: string | null;
  }) {
    if (input.refName === null) return;
    const paths = yield* projections.getThreadWorktreePaths({ includeArchived: true });
    const matchingPaths = new Set<string>();
    yield* Effect.forEach(
      new Set(paths.map((thread) => thread.worktreePath)),
      // Per-path loop; reconcile owns the span.
      Effect.fnUntraced(function* (worktreePath) {
        const realPath =
          worktreePath === input.cwd
            ? worktreePath
            : yield* fs.realPath(worktreePath).pipe(Effect.orElseSucceed(() => null));
        if (realPath === input.cwd) matchingPaths.add(worktreePath);
      }),
      opts,
    );
    const matchingThreads = new Map(
      paths
        .filter((thread) => matchingPaths.has(thread.worktreePath))
        .map((thread) => [thread.threadId, thread.worktreePath]),
    );
    if (matchingThreads.size === 0) return;
    const rows = yield* Effect.forEach(matchingThreads.keys(), projections.findThread, opts);
    const live = rows.flatMap((t) => (t !== null && t.deletedAt === null ? [t] : []));
    const sharing = live.filter(
      (thread) =>
        thread.worktreePath === matchingThreads.get(thread.id) && thread.branch !== input.refName,
    );
    // Same order as the shell snapshot: each update stamps updatedAt, so this keeps recency order.
    sharing.sort(
      (a, b) =>
        Number(a.archivedAt !== null) - Number(b.archivedAt !== null) ||
        DateTime.toEpochMillis(a.updatedAt) - DateTime.toEpochMillis(b.updatedAt) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    if (sharing.length === 0) return;
    // Status events may queue behind a generated rename or another checkout.
    if ((yield* currentBranch(input.cwd)) !== input.refName) return;
    for (const thread of sharing) {
      yield* threads
        .dispatch({
          type: "thread.metadata.update",
          commandId: CommandId.make(yield* randomUuidV4),
          threadId: thread.id,
          branch: input.refName,
          expectedBranch: thread.branch,
          expectedWorktreePath: thread.worktreePath,
        })
        .pipe(
          Effect.catchTags({
            OrchestratorDispatchError: (cause) =>
              Effect.logWarning("Worktree branch update was rejected", {
                threadId: thread.id,
                cause,
              }),
          }),
        );
    }
  });
});

export const makeReconcile = Effect.flatMap(GitWorkflowService.GitWorkflowService, (git) =>
  makeReconcileWith((cwd) => git.currentBranch(cwd)),
);

export const layerWith = (dependencies: WorktreeBranchSyncDependencies) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const reconcile = yield* makeReconcileWith(dependencies.currentBranch);
      // Each update waits on its thread's lock, so a busy thread delays only its own worktree.
      const worktrees = yield* KeyedLock.makeRunner<string>();
      yield* forkParked(
        Stream.runForEach(dependencies.branchChanges, (input) =>
          worktrees.run(
            input.cwd,
            reconcile(input).pipe(
              Effect.catchCause((cause) =>
                Effect.logWarning("Failed to reconcile worktree branch", { cwd: input.cwd, cause }),
              ),
            ),
          ),
        ),
      );
    }),
  );

const ENDED_RUN_STATUSES: ReadonlySet<string> = new Set([
  "completed",
  "interrupted",
  "failed",
  "cancelled",
]);

/**
 * Project-folder threads share a checkout, so a branch change there is not every thread's.
 * When a turn ends, the thread that ran it adopts the folder's branch: its agent worked there.
 */
const makeFollowProjectFolderBranch = Effect.gen(function* () {
  const threads = yield* ThreadManagement.ThreadManagementService;
  const git = yield* GitWorkflowService.GitWorkflowService;
  const projects = yield* ProjectStore.ProjectStoreV2;
  return Effect.fn("WorktreeBranchSync.followProjectFolderBranch")(function* (
    event: OrchestrationV2DomainEvent,
  ) {
    if (event.type !== "run.updated" || !ENDED_RUN_STATUSES.has(event.payload.status)) return;
    const thread = yield* threads.getThreadShell(event.threadId);
    if (thread === null || thread.worktreePath !== null || thread.branch === null) return;
    if (thread.activeRunId !== null && thread.activeRunId !== event.payload.id) return;
    const project = yield* projects.getShell(thread.projectId);
    if (Option.isNone(project)) return;
    const branch = yield* git.currentBranch(project.value.workspaceRoot);
    if (branch === null || branch === thread.branch) return;
    yield* threads
      .dispatch({
        type: "thread.metadata.update",
        commandId: CommandId.make(yield* randomUuidV4),
        threadId: thread.id,
        branch,
        expectedBranch: thread.branch,
        expectedWorktreePath: null,
      })
      .pipe(
        Effect.catchTags({
          OrchestratorDispatchError: (cause) =>
            Effect.logWarning("Project folder branch update was rejected", {
              threadId: thread.id,
              cause,
            }),
        }),
      );
  });
});

const layerFollowProjectFolderBranch = Layer.effectDiscard(
  Effect.gen(function* () {
    const followProjectFolderBranch = yield* makeFollowProjectFolderBranch;
    const threads = yield* ThreadManagement.ThreadManagementService;
    yield* forkParked(
      Stream.runForEach(threads.streamDomainEvents, (event) =>
        followProjectFolderBranch(event).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("Failed to follow the project folder's branch", {
              threadId: event.threadId,
              cause,
            }),
          ),
        ),
      ),
    );
  }),
);

export const layer = Layer.merge(
  Layer.unwrap(
    Effect.gen(function* () {
      const broadcaster = yield* VcsStatusBroadcaster.VcsStatusBroadcaster;
      const git = yield* GitWorkflowService.GitWorkflowService;
      return layerWith({
        currentBranch: (cwd) => git.currentBranch(cwd),
        branchChanges: broadcaster.streamBranchChanges,
      });
    }),
  ),
  layerFollowProjectFolderBranch,
);
