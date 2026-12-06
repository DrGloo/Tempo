// The cross-project thread list behind the TUI's thread browser.
import {
  applyShellStreamEventsWithStatus,
  mergeShellSnapshotProjects,
} from "@drgloo/client-runtime/state/shell-reducer";
import { presentThreadShell } from "@drgloo/client-runtime/state/models";
import { hasUnseenRunFailure } from "@drgloo/client-runtime/state/thread-settled";
import { sortThreads } from "@drgloo/client-runtime/state/thread-sort";
import {
  EnvironmentId,
  IsoDateTime,
  isListedThreadLineage,
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationProjectShell,
  type OrchestrationV2ShellSnapshot,
  type OrchestrationV2ShellStreamItem,
  type OrchestrationV2ThreadShell,
  type ProjectId,
  type ThreadId,
} from "@drgloo/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import type { CodeServerConnection } from "./codeClient.ts";
import { CodeCliError, newCommandId } from "./codeSession.ts";

export type ShellSnapshot = OrchestrationV2ShellSnapshot;

export type ThreadListStatus =
  | "approval"
  | "input"
  | "running"
  | "waiting"
  | "failed"
  | "unread"
  | "idle";

export type PendingChildRequest = "approval" | "user_input";

const LOCAL_ENVIRONMENT = EnvironmentId.make("local");

/** The same precedence as the web sidebar's status pill. */
export function threadListStatus(
  shell: OrchestrationV2ThreadShell,
  childRequest: PendingChildRequest | null = null,
): ThreadListStatus {
  const thread = presentThreadShell(LOCAL_ENVIRONMENT, shell, childRequest);
  if (thread.hasPendingApprovals || childRequest === "approval") return "approval";
  if (thread.hasPendingUserInput || childRequest === "user_input") return "input";
  const status = thread.runtime?.status;
  if (status === "running" && thread.blockedOnThreadWait === true) return "waiting";
  if (
    status === "running" ||
    status === "waiting" ||
    status === "preparing" ||
    status === "starting" ||
    status === "queued"
  ) {
    return "running";
  }
  if (hasUnseenRunFailure(thread)) return "failed";
  return hasUnseenCompletion(thread) ? "unread" : "idle";
}

function hasUnseenCompletion(thread: ReturnType<typeof presentThreadShell>): boolean {
  const run = thread.latestRun;
  if (!run?.completedAt || run.status === "interrupted" || run.status === "cancelled") return false;
  if (!thread.lastVisitedAt) return false;
  return Date.parse(run.completedAt) > Date.parse(thread.lastVisitedAt);
}

/** A hidden subagent's open request is shown on its nearest listed ancestor, as on web. */
function childRequests(
  threads: ReadonlyArray<OrchestrationV2ThreadShell>,
): ReadonlyMap<ThreadId, PendingChildRequest> {
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  const requests = new Map<ThreadId, PendingChildRequest>();
  for (const child of threads) {
    const request = child.pendingRuntimeRequest;
    if (child.lineage.relationshipToParent !== "subagent" || request === null) continue;
    if (request.kind === "auth_refresh") continue;
    const seen = new Set<ThreadId>();
    let parentId = child.lineage.parentThreadId;
    while (parentId !== null && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (parent === undefined) break;
      if (isListedThreadLineage(parent.lineage)) {
        const kind = request.kind === "user_input" ? "user_input" : "approval";
        if (requests.get(parent.id) !== "approval") requests.set(parent.id, kind);
        break;
      }
      parentId = parent.lineage.parentThreadId;
    }
  }
  return requests;
}

export type BrowserRow =
  | {
      readonly kind: "project";
      readonly key: string;
      readonly projectId: ProjectId;
      readonly title: string;
      readonly count: number;
    }
  | {
      readonly kind: "thread";
      readonly key: string;
      readonly projectId: ProjectId;
      readonly thread: OrchestrationV2ThreadShell;
      readonly status: ThreadListStatus;
    };

/** Project headers followed by their listed threads, most recently active first. */
export function buildBrowserRows(
  snapshot: OrchestrationV2ShellSnapshot,
  query: string,
): ReadonlyArray<BrowserRow> {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => {
    const lower = text.toLowerCase();
    return terms.every((term) => lower.includes(term));
  };
  const requests = childRequests(snapshot.threads);
  const byProject = new Map<ProjectId, Array<OrchestrationV2ThreadShell>>();
  for (const thread of snapshot.threads) {
    if (thread.archivedAt !== null || thread.deletedAt !== null) continue;
    if (!isListedThreadLineage(thread.lineage)) continue;
    const group = byProject.get(thread.projectId);
    if (group === undefined) byProject.set(thread.projectId, [thread]);
    else group.push(thread);
  }
  const groups = snapshot.projects.flatMap((project: OrchestrationProjectShell) => {
    const all = byProject.get(project.id) ?? [];
    if (project.archivedAt != null && all.length === 0) return [];
    const threads = all.filter((thread) =>
      matches(`${thread.title} ${project.title} ${thread.branch ?? ""}`),
    );
    if (threads.length === 0 && !matches(project.title)) return [];
    const presented = threads.map((thread) => presentThreadShell(LOCAL_ENVIRONMENT, thread));
    const sorted = sortThreads(presented, "updated_at").map((thread) => thread.source);
    const latest = Math.max(0, ...all.map((thread) => thread.updatedAt.epochMilliseconds));
    return [{ project, threads: sorted, latest }];
  });
  return groups
    .toSorted((a, b) => b.latest - a.latest || a.project.title.localeCompare(b.project.title))
    .flatMap(({ project, threads }): Array<BrowserRow> => [
      {
        kind: "project",
        key: `p:${project.id}`,
        projectId: project.id,
        title: project.title,
        count: threads.length,
      },
      ...threads.map((thread) => ({
        kind: "thread" as const,
        key: `t:${thread.id}`,
        projectId: project.id,
        thread,
        status: threadListStatus(thread, requests.get(thread.id) ?? null),
      })),
    ]);
}

export function applyShellItem(
  current: OrchestrationV2ShellSnapshot | undefined,
  item: OrchestrationV2ShellStreamItem,
): { readonly snapshot: OrchestrationV2ShellSnapshot | undefined; readonly stale: boolean } {
  if (item.kind === "snapshot") {
    const roots = item.resolvedRepositoryIdentityRoots;
    // A snapshot that names identity roots only refreshes projects; its thread list is empty.
    if (roots === undefined) return { snapshot: item.snapshot, stale: false };
    if (current === undefined) return { snapshot: undefined, stale: false };
    const projects = mergeShellSnapshotProjects(current, item.snapshot, {
      resolvedRepositoryIdentityRoots: roots,
    });
    return { snapshot: { ...current, projects: projects.projects }, stale: false };
  }
  if (!("sequence" in item) || current === undefined) return { snapshot: current, stale: false };
  const applied = applyShellStreamEventsWithStatus(current, [item]);
  return { snapshot: applied.snapshot, stale: applied.missingPatchTarget };
}

/**
 * Follows every project and thread. Runs until interrupted or the stream ends, resubscribing for a
 * fresh snapshot if a patch names a thread this copy does not have.
 */
export const followShell = Effect.fn("cli.code.followShell")(function* (
  connection: CodeServerConnection,
  onSnapshot: (snapshot: OrchestrationV2ShellSnapshot) => void,
) {
  for (;;) {
    let snapshot: OrchestrationV2ShellSnapshot | undefined;
    let stale = false;
    yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.subscribeShell]({ compactShell: true }).pipe(
      Stream.map((item) => {
        const applied = applyShellItem(snapshot, item);
        stale = applied.stale;
        if (!stale && applied.snapshot !== undefined && applied.snapshot !== snapshot) {
          snapshot = applied.snapshot;
          onSnapshot(snapshot);
        }
        return stale;
      }),
      Stream.takeUntil((needsResubscribe) => needsResubscribe),
      Stream.runDrain,
    );
    if (!stale) return;
  }
});

/** One snapshot of every project and thread. */
export const readShellSnapshot = Effect.fn("cli.code.readShellSnapshot")(function* (
  connection: CodeServerConnection,
) {
  const first = yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.subscribeShell]({
    compactShell: true,
  }).pipe(
    Stream.filter((item) => item.kind === "snapshot"),
    Stream.runHead,
    Effect.mapError(() => new CodeCliError({ detail: "Could not load the project list." })),
  );
  if (Option.isNone(first) || first.value.kind !== "snapshot") {
    return yield* new CodeCliError({ detail: "Could not load the project list." });
  }
  return first.value.snapshot;
});

/** Records that the user has seen the thread, which clears its unread mark everywhere. */
export const visitThread = Effect.fn("cli.code.visitThread")(function* (
  connection: CodeServerConnection,
  input: { readonly threadId: ThreadId; readonly visitedAt: string; readonly opened: boolean },
) {
  yield* connection.rpc[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
    type: "thread.visit",
    commandId: newCommandId(),
    threadId: input.threadId,
    visitedAt: IsoDateTime.make(input.visitedAt),
    ...(input.opened ? { opened: true } : {}),
  }).pipe(
    Effect.mapError(
      (cause) => new CodeCliError({ detail: `Could not mark the thread read: ${String(cause)}` }),
    ),
  );
});
