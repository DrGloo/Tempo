import { resolveOlderSettledScopes } from "@drgloo/client-runtime/state/thread-list";
import {
  buildBoringProjectFolderScopes,
  resolveProjectFolderNewThreadProject,
  toProjectFolderGroups,
  type HomeProjectScope,
} from "@drgloo/client-runtime/state/home-project-scopes";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@drgloo/client-runtime/state/shell";
import { type ThreadListProjectFolders } from "@drgloo/client-runtime/state/thread-list";
import type { OlderSettledScope } from "@drgloo/client-runtime/state/threads";
import { EnvironmentId, type ProjectId } from "@drgloo/contracts";
import type { SnoozePresetSetting } from "@drgloo/contracts/settings";
import { useLocale, useMessages } from "gt-react-native";
import { useState, useMemo, useSyncExternalStore } from "react";

import { scopedProjectKey, scopedThreadKey } from "../../lib/scopedEntities";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "../../state/olderSettledShelf";
import type { PendingNewTask } from "../../state/use-pending-new-tasks";
import {
  buildThreadListItems,
  buildThreadListRowItems,
  getThreadListOrderedSections,
  resolveThreadListSnoozePresetsByEnvironment,
  threadListInboxReturns,
  threadListLayoutTime,
} from "./threadList";
import { computeThreadMoveAvailability, type ThreadMoveAvailability } from "./threadOrder";

const EMPTY_MOVE_AVAILABILITY: ReadonlyMap<string, ThreadMoveAvailability> = new Map();
const EMPTY_MATCHED_THREAD_KEYS: ReadonlySet<string> = new Set();

/**
 * Screens' select handlers read the content-only key set; a fresh one per list rebuild gave
 * every row a new handler whenever any thread shell changed. Keyed by a string, the set keeps
 * its identity until its keys change.
 */
// Ids are JSON-encoded because an environment id may contain any character, newlines included.
function useEnvironmentIdSet(jsonIds: string): ReadonlySet<EnvironmentId> {
  return useMemo(
    () => new Set((JSON.parse(jsonIds) as string[]).map((id) => EnvironmentId.make(id))),
    [jsonIds],
  );
}

function useKeySet(newlineSeparatedKeys: string): ReadonlySet<string> {
  return useMemo(
    () => new Set(newlineSeparatedKeys.length === 0 ? [] : newlineSeparatedKeys.split("\n")),
    [newlineSeparatedKeys],
  );
}

export function useThreadListSnoozePresets(
  settings: ReadonlyMap<EnvironmentId, ReadonlyArray<SnoozePresetSetting> | undefined>,
  now: string,
) {
  const resolve = useMessages();
  const locale = useLocale();
  const minute = threadListMinute(now);
  const presetsByEnvironment = useMemo(
    () => resolveThreadListSnoozePresetsByEnvironment(settings, minute, resolve, locale),
    [settings, minute, resolve, locale],
  );
  return { locale, presetsByEnvironment };
}

function threadListMinute(now: string) {
  return `${now.slice(0, 16)}:00.000Z`;
}

type LayoutInput = Parameters<typeof buildThreadListItems>[0];

/**
 * The React Compiler drops unread dependencies, so pass the expired-grace version through
 * this call to keep inbox updates tied to its subscription.
 */
function observeInbox(
  threads: Parameters<typeof threadListInboxReturns.observe>[0],
  _expiredGraceVersion: number,
) {
  return threadListInboxReturns.observe(threads);
}

/**
 * Shelf callbacks prevent compiler caching across the whole derivation, so each stage keeps
 * its own memo boundary to preserve the list's identity during unrelated navigation renders.
 */
export function useThreadList(input: {
  readonly threads: LayoutInput["threads"];
  readonly pendingTasks: ReadonlyArray<PendingNewTask>;
  readonly environmentId: EnvironmentId | null;
  readonly projectRefs: LayoutInput["projectRefs"];
  readonly searchQuery: string;
  /** Threads that match the search by content, keyed like `threadSearchMatchKey`. */
  readonly searchMatches: ReadonlyMap<string, unknown>;
  readonly settlementEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly snoozeEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly pinReorderEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly activeReorderEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly queuedThreadKeys: ReadonlySet<string>;
  readonly projectFolders?: ThreadListProjectFolders | null;
  readonly settledLimit: number;
  readonly now: string;
  readonly pendingOrder: LayoutInput["pendingOrder"];
  readonly shelfPreferencesLoaded: boolean;
  readonly toggledGroupKeys?: ReadonlySet<string>;
  readonly workingShelfEnabled: boolean;
  readonly workingShelfExpanded: boolean;
  readonly snoozedShelfExpanded: boolean;
  readonly settledShelfExpanded: boolean;
  readonly selectedThreadKey: string | null;
  readonly deferSecondaryWork?: boolean;
}) {
  // Rows hold resolved text, so two builds of an unchanged row compare equal; a language switch rebuilds them.
  const messages = useMessages();
  const { threads, workingShelfEnabled, deferSecondaryWork = false } = input;
  const unarchivedThreads = useMemo(
    () => threads.filter((thread) => thread.archivedAt === null),
    [threads],
  );
  const layoutTime = useMemo(
    () =>
      threadListLayoutTime({
        threads: unarchivedThreads,
        now: input.now,
        searchQuery: input.searchQuery,
      }),
    [unarchivedThreads, input.now, input.searchQuery],
  );
  // A thread can stop working when the threads change, or when its exit grace expires.
  const inboxVersion = useSyncExternalStore(
    threadListInboxReturns.subscribe,
    threadListInboxReturns.getSnapshot,
  );
  const inbox = useMemo(
    () => observeInbox(workingShelfEnabled ? threads : null, inboxVersion),
    [threads, workingShelfEnabled, inboxVersion],
  );
  // Compute move availability per section in one pass; skip completely when reordering is disabled or before first paint.
  const moveAvailability = useMemo(() => {
    if (deferSecondaryWork) return EMPTY_MOVE_AVAILABILITY;
    const includePinned = input.pinReorderEnvironmentIds.size > 0;
    const includeActive = !workingShelfEnabled && input.activeReorderEnvironmentIds.size > 0;
    if (!includePinned && !includeActive) return EMPTY_MOVE_AVAILABILITY;
    const sections = getThreadListOrderedSections({
      threads: unarchivedThreads,
      includePinned,
      includeActive,
      pendingOrder: input.pendingOrder,
      now: layoutTime,
      settlementEnvironmentIds: input.settlementEnvironmentIds,
      snoozeEnvironmentIds: input.snoozeEnvironmentIds,
      queuedThreadKeys: input.queuedThreadKeys,
    });
    const pinnedAvailability =
      includePinned && sections.pinned.length > 0
        ? computeThreadMoveAvailability({
            allThreads: unarchivedThreads,
            section: "pinned",
            pendingOrder: input.pendingOrder,
            reorderableEnvironmentIds: input.pinReorderEnvironmentIds,
            ordered: sections.pinned,
          })
        : null;
    const activeAvailability =
      includeActive && sections.active.length > 0
        ? computeThreadMoveAvailability({
            allThreads: unarchivedThreads,
            section: "active",
            pendingOrder: input.pendingOrder,
            reorderableEnvironmentIds: input.activeReorderEnvironmentIds,
            ordered: sections.active,
          })
        : null;
    if (pinnedAvailability === null && activeAvailability === null) return EMPTY_MOVE_AVAILABILITY;
    if (pinnedAvailability === null) return activeAvailability!;
    if (activeAvailability === null) return pinnedAvailability;
    return new Map([...pinnedAvailability, ...activeAvailability]);
  }, [
    unarchivedThreads,
    input.pendingOrder,
    input.pinReorderEnvironmentIds,
    input.activeReorderEnvironmentIds,
    layoutTime,
    input.settlementEnvironmentIds,
    input.snoozeEnvironmentIds,
    input.queuedThreadKeys,
    workingShelfEnabled,
    deferSecondaryWork,
  ]);
  // Older settled threads load in pages; the shelf lists them only as far as they are loaded.
  const scopes = useMemo(
    () =>
      olderSettledScopes({
        environmentId: input.environmentId,
        projectRefs: input.projectRefs,
        settlementEnvironmentIds: input.settlementEnvironmentIds,
      }),
    [input.environmentId, input.projectRefs, input.settlementEnvironmentIds],
  );
  const olderSettledShelf = useOlderSettledShelf({
    scopes,
    expanded: input.settledShelfExpanded,
    // A search lists only matches, so the shelf would page forever; loaded pages stay.
    visibleCount: input.searchQuery.trim().length === 0 ? input.settledLimit : 0,
  });
  const { environments: olderShelfEnvironments, isListed, unloadedCount } = olderSettledShelf;
  const {
    pendingOrder,
    environmentId,
    projectRefs,
    searchQuery,
    searchMatches,
    settlementEnvironmentIds,
    snoozeEnvironmentIds,
    queuedThreadKeys,
    settledLimit,
    workingShelfExpanded,
    snoozedShelfExpanded,
    settledShelfExpanded,
    selectedThreadKey,
    projectFolders: inputProjectFolders = null,
  } = input;
  const { returnedAt: inboxReturnAt, isWorking: inboxIsWorking } = inbox;
  const layout = useMemo(() => {
    let hasOlderSettled = false;
    for (const entry of olderShelfEnvironments.values()) {
      if (entry.older !== null) {
        hasOlderSettled = true;
        break;
      }
    }
    let unloadedSettledCount = 0;
    if (hasOlderSettled && scopes.length > 0) {
      const scopeProjectsByEnvironment = new Map<EnvironmentId, ReadonlySet<ProjectId> | null>();
      for (const scope of scopes) {
        scopeProjectsByEnvironment.set(
          scope.environmentId,
          scope.projectIds === null ? null : new Set(scope.projectIds),
        );
      }
      const inScopeThreads = unarchivedThreads.filter((thread) => {
        if (!scopeProjectsByEnvironment.has(thread.environmentId)) return false;
        const projectIds = scopeProjectsByEnvironment.get(thread.environmentId);
        return projectIds === null || projectIds?.has(thread.projectId) === true;
      });
      unloadedSettledCount = unloadedCount(inScopeThreads);
    }
    const matchedThreadKeys =
      searchMatches.size === 0 ? EMPTY_MATCHED_THREAD_KEYS : new Set(searchMatches.keys());
    return buildThreadListItems({
      pendingOrder,
      threads: unarchivedThreads,
      environmentId,
      projectRefs,
      searchQuery,
      matchedThreadKeys,
      settlementEnvironmentIds,
      snoozeEnvironmentIds,
      queuedThreadKeys,
      settledLimit,
      projectFolders: inputProjectFolders,
      now: layoutTime,
      workingShelfEnabled,
      workingShelfExpanded,
      inboxReturnAt,
      isWorking: inboxIsWorking,
      snoozedShelfExpanded,
      settledShelfExpanded,
      selectedThreadKey,
      isListedSettled: isListed,
      unloadedSettledCount,
    });
  }, [
    pendingOrder,
    unarchivedThreads,
    environmentId,
    projectRefs,
    searchQuery,
    searchMatches,
    settlementEnvironmentIds,
    snoozeEnvironmentIds,
    queuedThreadKeys,
    settledLimit,
    layoutTime,
    inputProjectFolders,
    workingShelfEnabled,
    workingShelfExpanded,
    inboxReturnAt,
    inboxIsWorking,
    snoozedShelfExpanded,
    settledShelfExpanded,
    selectedThreadKey,
    olderShelfEnvironments,
    isListed,
    unloadedCount,
    scopes,
  ]);
  const olderSettledFailed = useOlderSettledShelfGrowth(
    olderSettledShelf,
    layout.listedSettledThreads,
  );
  const contentOnlyThreadKeys = useKeySet([...layout.contentOnlyThreadKeys].sort().join("\n"));
  const pendingTasks = useMemo(() => {
    const scopedProjectKeys =
      input.projectRefs == null
        ? null
        : new Set(
            input.projectRefs.map((ref) => scopedProjectKey(ref.environmentId, ref.projectId)),
          );
    const searchQuery = input.searchQuery.trim().toLocaleLowerCase();
    return input.pendingTasks.filter(
      (pendingTask) =>
        (input.environmentId === null || pendingTask.environmentId === input.environmentId) &&
        (scopedProjectKeys === null ||
          scopedProjectKeys.has(
            scopedProjectKey(pendingTask.environmentId, pendingTask.projectId),
          )) &&
        (searchQuery.length === 0 || pendingTask.title.toLocaleLowerCase().includes(searchQuery)),
    );
  }, [input.projectRefs, input.searchQuery, input.pendingTasks, input.environmentId]);
  // Keyed by the environments of the rows that could reorder, so another host cannot rebuild them.
  const reorderRowEnvironments = useMemo(() => {
    const pinned = new Set<EnvironmentId>();
    const unpinned = new Set<EnvironmentId>();
    for (const item of layout.items) {
      if (item.snoozed) continue;
      if (item.pinned) pinned.add(item.thread.environmentId);
      else if (!workingShelfEnabled) unpinned.add(item.thread.environmentId);
    }
    return { pinned, unpinned };
  }, [layout.items, workingShelfEnabled]);
  const listedKey = (ids: ReadonlySet<EnvironmentId>, shown: ReadonlySet<EnvironmentId>) =>
    JSON.stringify([...ids].filter((id) => shown.has(id)).sort());
  const pinReorderEnvironmentIds = useEnvironmentIdSet(
    listedKey(input.pinReorderEnvironmentIds, reorderRowEnvironments.pinned),
  );
  const activeReorderEnvironmentIds = useEnvironmentIdSet(
    listedKey(input.activeReorderEnvironmentIds, reorderRowEnvironments.unpinned),
  );
  // Rows read a missing entry as unmovable; keying by movable entries keeps rows when nothing moved.
  const listedMoveAvailabilityKey = useMemo(
    () =>
      JSON.stringify(
        [...moveAvailability]
          .filter(
            ([key, move]) =>
              (move.canMoveUp || move.canMoveDown) &&
              (input.environmentId === null || key.startsWith(`${input.environmentId}:`)),
          )
          .map(([key, move]) => [key, move.canMoveUp, move.canMoveDown]),
      ),
    [moveAvailability, input.environmentId],
  );
  const listedMoveAvailability = useMemo(
    () =>
      new Map(
        (JSON.parse(listedMoveAvailabilityKey) as [string, boolean, boolean][]).map(
          ([key, canMoveUp, canMoveDown]) => [key, { canMoveUp, canMoveDown }],
        ),
      ),
    [listedMoveAvailabilityKey],
  );
  const items = useMemo(
    () =>
      buildThreadListRowItems({
        items: layout.items,
        pendingTasks,
        workingCount: layout.workingCount,
        workingShelfExpanded: input.workingShelfExpanded,
        workingShelfHeaderIndex: layout.workingShelfHeaderIndex,
        snoozedCount: layout.snoozedCount,
        snoozedShelfExpanded: input.snoozedShelfExpanded,
        snoozedShelfHeaderIndex: layout.snoozedShelfHeaderIndex,
        projectFolders: layout.projectFolders,
        settledCount: layout.settledCount,
        settledShelfExpanded: input.settledShelfExpanded,
        settledShelfHeaderIndex: layout.settledShelfHeaderIndex,
        snoozeLabelNow: threadListMinute(input.now),
        snoozeEnvironmentIds: input.snoozeEnvironmentIds,
        pinReorderEnvironmentIds,
        activeReorderEnvironmentIds,
        workingShelfEnabled,
        queuedThreadKeys: input.queuedThreadKeys,
        moveAvailability: listedMoveAvailability,
        shelfPreferencesLoading: !input.shelfPreferencesLoaded,
        resolve: messages,
        ...(deferSecondaryWork ? { maxItems: 20 } : {}),
      }),
    [
      layout,
      pendingTasks,
      input.workingShelfExpanded,
      input.snoozedShelfExpanded,
      input.settledShelfExpanded,
      input.now,
      input.snoozeEnvironmentIds,
      pinReorderEnvironmentIds,
      activeReorderEnvironmentIds,
      workingShelfEnabled,
      input.queuedThreadKeys,
      listedMoveAvailability,
      input.shelfPreferencesLoaded,
      deferSecondaryWork,
      messages,
    ],
  );
  return { layout, items, contentOnlyThreadKeys, olderSettledShelf, olderSettledFailed };
}

/** The list's scope per environment: its projects there, or every project. */
function olderSettledScopes(input: {
  readonly environmentId: EnvironmentId | null;
  readonly projectRefs: LayoutInput["projectRefs"];
  readonly settlementEnvironmentIds: ReadonlySet<EnvironmentId>;
}): ReadonlyArray<OlderSettledScope> {
  const environmentIds =
    input.environmentId === null ? [...input.settlementEnvironmentIds] : [input.environmentId];
  return resolveOlderSettledScopes({ environmentIds, projectRefs: input.projectRefs });
}

const EMPTY_PROJECT_SCOPES: ReadonlyMap<string, HomeProjectScope> = new Map();

export function useThreadListProjectFolders(input: {
  readonly enabled: boolean;
  readonly projectScopes: ReadonlyArray<HomeProjectScope>;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly filterScope: HomeProjectScope | null;
  readonly collapsedKeys: ReadonlySet<string>;
  readonly selectedThreadKey: string | null;
}) {
  const { enabled, projectScopes, threads, filterScope, collapsedKeys, selectedThreadKey } = input;
  const [showAllKeys, setShowAllKeys] = useState<ReadonlySet<string>>(() => new Set());
  const scopeByKey = useMemo(() => {
    if (!enabled) return EMPTY_PROJECT_SCOPES;
    const scopes = filterScope !== null ? [filterScope] : projectScopes;
    return new Map(scopes.map((scope) => [scope.key, scope] as const));
  }, [enabled, projectScopes, filterScope]);
  const projectFolders = useMemo((): ThreadListProjectFolders | null => {
    if (!enabled) return null;
    const scopes = buildBoringProjectFolderScopes({ projectScopes, threads, filterScope });
    return {
      groups: toProjectFolderGroups(scopes, filterScope !== null),
      collapsedKeys,
      showAllKeys,
    };
  }, [enabled, projectScopes, threads, filterScope, collapsedKeys, showAllKeys]);
  const selectedThread =
    selectedThreadKey === null
      ? undefined
      : threads.find((t) => scopedThreadKey(t.environmentId, t.id) === selectedThreadKey);
  const preferredProjectRef = selectedThread
    ? { environmentId: selectedThread.environmentId, projectId: selectedThread.projectId }
    : null;
  const toggleShowAll = (folderKey: string) =>
    setShowAllKeys((current) => {
      const next = new Set(current);
      if (!next.delete(folderKey)) next.add(folderKey);
      return next;
    });
  return {
    projectFolders,
    scopeByKey,
    preferredProjectKey: preferredProjectRef
      ? scopedProjectKey(preferredProjectRef.environmentId, preferredProjectRef.projectId)
      : null,
    toggleShowAll,
    resolveNewThreadProject: (
      scope: HomeProjectScope,
      canOperate: (environmentId: EnvironmentId) => boolean,
    ): EnvironmentProject | undefined =>
      resolveProjectFolderNewThreadProject({ scope, preferredProjectRef, canOperate }),
  };
}
