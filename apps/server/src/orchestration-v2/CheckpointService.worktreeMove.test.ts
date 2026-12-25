import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { NodeId, ProviderThreadId, RunId, ThreadId } from "@drgloo/contracts/baseSchemas";
import { type OrchestrationV2CheckpointScope } from "@drgloo/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as CheckpointStore from "../checkpointing/CheckpointStore.ts";
import * as VcsDriverRegistry from "../vcs/VcsDriverRegistry.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as WorkspaceFolders from "../workspace/WorkspaceFolders.ts";
import { isCheckpointRestoreIsolated } from "./CheckpointRestoreSafety.ts";
import * as CheckpointService from "./CheckpointService.ts";
import * as IdAllocator from "@drgloo/provider-core/server/IdAllocator";

const layerNode = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
const layerVcsProcess = VcsProcess.layer.pipe(Layer.provide(layerNode));
const layerGitCheckpoints = CheckpointService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      IdAllocator.layer,
      CheckpointStore.layer.pipe(
        Layer.provide(VcsDriverRegistry.layer.pipe(Layer.provide(layerVcsProcess))),
        Layer.provide(layerNode),
      ),
      Layer.mock(WorkspaceFolders.WorkspaceFolders)({
        forThread: () => Effect.succeed({ folders: [], extraRoots: [] }),
        submodules: () => Effect.succeed([]),
      }),
    ),
  ),
  Layer.provideMerge(layerVcsProcess),
  Layer.provideMerge(layerNode),
);

/** Every file under a folder (outside `.git`) with its contents, to prove a folder did not change. */
const folderContents = Effect.fn("folderContents")(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const entries = yield* fileSystem.readDirectory(folder, { recursive: true });
  const contents: Record<string, string> = {};
  for (const entry of entries.toSorted()) {
    if (entry === ".git" || entry.startsWith(`.git${path.sep}`)) continue;
    const absolute = path.join(folder, entry);
    if ((yield* fileSystem.stat(absolute)).type !== "File") continue;
    contents[entry] = yield* fileSystem.readFileString(absolute);
  }
  return contents;
});

// Turn 1 runs in worktree A; the thread then moves to worktree B, a branch of the same repository
// with a committed file of its own and an uncommitted edit, and turn 2 adds one file there.
const runTurnsAcrossWorktrees = Effect.fn("runTurnsAcrossWorktrees")(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const vcsProcess = yield* VcsProcess.VcsProcess;
  const checkpoints = yield* CheckpointService.CheckpointServiceV2;
  const git = (cwd: string, ...args: ReadonlyArray<string>) =>
    vcsProcess.run({ operation: "CheckpointService.worktreeMove.test", command: "git", cwd, args });
  const root = yield* fileSystem.realPath(
    yield* fileSystem.makeTempDirectoryScoped({ prefix: "tempo-checkpoint-worktrees-" }),
  );
  const repo = path.join(root, "repo");
  const worktreeA = path.join(root, "worktree-a");
  const worktreeB = path.join(root, "worktree-b");
  yield* fileSystem.makeDirectory(repo);
  yield* git(repo, "init", "--initial-branch=main");
  yield* git(repo, "config", "user.email", "test@test.com");
  yield* git(repo, "config", "user.name", "Test");
  yield* fileSystem.writeFileString(path.join(repo, "shared.txt"), "shared\n");
  yield* git(repo, "add", ".");
  yield* git(repo, "commit", "-m", "initial");
  yield* git(repo, "worktree", "add", "-b", "branch-a", worktreeA);
  yield* git(repo, "worktree", "add", "-b", "branch-b", worktreeB);
  yield* fileSystem.writeFileString(path.join(worktreeB, "b-only.txt"), "only on branch b\n");
  yield* git(worktreeB, "add", ".");
  yield* git(worktreeB, "commit", "-m", "branch b work");
  yield* fileSystem.writeFileString(path.join(worktreeB, "shared.txt"), "uncommitted in b\n");

  const threadId = ThreadId.make("thread:worktree-move");
  const providerThreadId = ProviderThreadId.make("provider-thread:worktree-move");
  const createdAt = DateTime.makeUnsafe("2026-11-04T00:00:00.000Z");
  // Scopes are projected by id: a later run's scope record replaces an earlier one with its id.
  const projectedScopes = new Map<string, OrchestrationV2CheckpointScope>();
  const runTurn = Effect.fn("runTurn")(function* (ordinal: number, cwd: string, file: string) {
    const runId = RunId.make(`run:worktree-move:${ordinal}`);
    const nodeId = NodeId.make(`node:worktree-move:${ordinal}`);
    const scope = yield* checkpoints.prepareRootRunScope({
      threadId,
      runId,
      rootNodeId: nodeId,
      providerThreadId,
      cwd,
      createdAt,
    });
    projectedScopes.set(scope.id, scope);
    yield* checkpoints.captureBaseline({ scope, ordinalWithinScope: ordinal - 1 });
    yield* fileSystem.writeFileString(path.join(cwd, file), `${file}\n`);
    return yield* checkpoints.capture({
      scope,
      runId,
      nodeId,
      ordinalWithinScope: ordinal,
      appRunOrdinal: ordinal,
      capturedAt: createdAt,
    });
  });

  const turn1 = yield* runTurn(1, worktreeA, "turn-1.txt");
  const turn2 = yield* runTurn(2, worktreeB, "turn-2.txt");
  const scopeOf = (checkpoint: typeof turn1) => projectedScopes.get(checkpoint.scopeId)!;
  return { git, repo, threadId, worktreeA, worktreeB, turn1, turn2, scopeOf, runTurn };
});

/** "Edit from here?" with "Revert files too", as admission and CheckpointRollbackService run it. */
const revertFiles = Effect.fn("revertFiles")(function* (input: {
  readonly threadId: ThreadId;
  readonly worktreePath: string;
  readonly scope: OrchestrationV2CheckpointScope;
  readonly checkpoint: Parameters<
    CheckpointService.CheckpointServiceV2["Service"]["restore"]
  >[0]["targets"][number]["checkpoint"];
}) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const checkpoints = yield* CheckpointService.CheckpointServiceV2;
  const isolated = yield* isCheckpointRestoreIsolated(
    { id: input.threadId, worktreePath: input.worktreePath },
    input.scope,
    null,
    {
      fileSystem,
      path,
      projections: {
        getShellSnapshot: () => Effect.succeed({ threads: [], archivedThreads: [] }),
        getRestoreIsolationThreads: () => Effect.succeed({ threads: [], peers: [] }),
        getCheckpointScopeCwds: () => Effect.succeed(new Map()),
        getLiveSessionCwds: () => Effect.succeed(new Map()),
      } as never,
      projects: {} as never,
    },
  );
  if (!isolated) return false;
  yield* checkpoints.restore({
    targets: [{ scope: input.scope, checkpoint: input.checkpoint }],
    scopes: [input.scope],
    whileRestored: Effect.void,
  });
  return true;
});

it.live("lists only turn 2's edit after the thread moves to another worktree of the repo", () =>
  Effect.gen(function* () {
    const { turn2 } = yield* runTurnsAcrossWorktrees();

    assert.deepEqual(
      turn2.files.map((file) => file.path),
      ["turn-2.txt"],
    );
  }).pipe(Effect.scoped, Effect.provide(layerGitCheckpoints)),
);

it.live("never writes a checkpoint taken in another worktree into the thread's worktree", () =>
  Effect.gen(function* () {
    const { threadId, worktreeA, worktreeB, turn1, turn2, scopeOf } =
      yield* runTurnsAcrossWorktrees();
    const before = {
      a: yield* folderContents(worktreeA),
      b: yield* folderContents(worktreeB),
    };

    const restored = yield* revertFiles({
      threadId,
      worktreePath: worktreeB,
      scope: scopeOf(turn1),
      checkpoint: turn1,
    });

    assert.isFalse(restored);
    assert.deepEqual(yield* folderContents(worktreeA), before.a);
    assert.deepEqual(yield* folderContents(worktreeB), before.b);

    // A turn taken in the thread's own worktree still restores, and only that worktree changes.
    yield* Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      yield* fileSystem.writeFileString(path.join(worktreeB, "after-turn-2.txt"), "later\n");
    });
    assert.isTrue(
      yield* revertFiles({
        threadId,
        worktreePath: worktreeB,
        scope: scopeOf(turn2),
        checkpoint: turn2,
      }),
    );
    assert.deepEqual(yield* folderContents(worktreeA), before.a);
    assert.deepEqual(yield* folderContents(worktreeB), before.b);
  }).pipe(Effect.scoped, Effect.provide(layerGitCheckpoints)),
);

it.live("a worktree recreated after a rollback lists only its next turn's edit", () =>
  Effect.gen(function* () {
    const checkpoints = yield* CheckpointService.CheckpointServiceV2;
    const { git, repo, worktreeA, worktreeB, turn2, scopeOf, runTurn } =
      yield* runTurnsAcrossWorktrees();

    // Back in worktree A with B removed, a rollback discards turn 2.
    yield* git(repo, "worktree", "remove", "--force", worktreeB);
    yield* checkpoints.deleteStaleRefs({
      scope: scopeOf(turn2),
      checkpoints: [turn2],
      fallbackCwd: worktreeA,
    });
    yield* git(repo, "worktree", "add", worktreeB, "branch-b");
    const turn3 = yield* runTurn(3, worktreeB, "turn-3.txt");

    assert.deepEqual(
      turn3.files.map((file) => file.path),
      ["turn-3.txt"],
    );
  }).pipe(Effect.scoped, Effect.provide(layerGitCheckpoints)),
);
