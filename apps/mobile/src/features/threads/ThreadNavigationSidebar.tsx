import { settleLaunchSplashHomeRows } from "../home/home-launch-splash";
import { ThreadPrDemandProvider } from "../../state/thread-pr-demand";
import { HomeFirstPaintReadyContext } from "../home/home-first-paint-gate";
import { use } from "react";
import { useWorkspaceTabControls } from "../layout/workspace/WorkspaceTabsContext";
import { useBarInset } from "../../components/ui/useBarInset";
import { homeProjectIconFallbacksByKey } from "@drgloo/client-runtime/state/home-project-scopes";
import {
  exitThreadSelection,
  IDLE_THREAD_SELECTION,
  type ThreadSelectionState,
} from "@drgloo/client-runtime/state/thread-selection";
import { useProjects } from "../../state/entities";
import { showMoreOlderSettled } from "../../state/olderSettledShelf";
import { flushBootSnapshotSync } from "../../persistence/boot-snapshot";
import { readBootSnapshotSync } from "../../persistence/boot-snapshot";
import { updateBootSnapshot } from "../../persistence/boot-snapshot";
import { shellCachesReadAtom } from "../../state/shell";
import { useThreadSearch } from "../../state/queries";
import { useSavedRemoteConnections } from "../../state/use-remote-environment-registry";
import { createListedThreadGroupsCache } from "@drgloo/client-runtime/state/thread-groups";
import { useGT, useMessages } from "gt-react-native";
import { useActiveNewTask } from "../../state/active-new-task";
import { ThreadUndoNotice } from "../home/ThreadUndoNotice";
import { useAndroidControlSizing } from "../../components/ui/useAndroidControlSizing";
import { pickableProjectGroups } from "@drgloo/client-runtime/state/project-grouping";
import {
  useAppearancePreferences,
  useAndroidFloatingTabs,
} from "../settings/appearance/AppearancePreferencesProvider";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@drgloo/client-runtime/state/shell";
import {
  groupProjectIdsByEnvironment,
  threadSearchMatchKey,
} from "@drgloo/client-runtime/state/thread-search";
import type { LegendListRef } from "@legendapp/list/react-native";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { THREAD_LIST_ROW_LAYOUT } from "./threadListAnimations";

import { useAtomValue } from "@effect/atom-react";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Platform,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { GestureDetector, useNativeGesture } from "react-native-gesture-handler";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { FLOATING_TABS } from "../layout/workspace/floating-workspace-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { scopedProjectKey, scopedThreadKey } from "../../lib/scopedEntities";
import { environmentThreadShells, steadyNavigationThreadShellsAtom } from "../../state/threads";
import { useThreadListShelfPreferences } from "./use-thread-list-shelf-preferences";
import { useThreadListNow } from "./use-thread-list-now";
import { usePendingThreadOrder } from "../../state/thread-order";
import { threadListEnvironmentsAtom } from "../../state/presentation";
import { threadRowPermissionsAtom } from "../../state/thread-row-permissions-atom";
import { DEFAULT_THREAD_ROW_PERMISSIONS } from "../../state/thread-row-permissions";
import {
  useLaunchingThreads,
  usePendingNewTasks,
  type PendingNewTask,
} from "../../state/use-pending-new-tasks";
import { useQueuedThreadKeys } from "../../state/use-thread-outbox";
import { useWorkspaceState } from "../../state/workspace";
const FIRST_PAINT_SAFETY_TIMEOUT_MS = 2000;
const LAYOUT_ANIMATIONS_IDLE_SETTLE_MS = 150;
import {
  useThreadListProjectFolders,
  useThreadList,
  useThreadListSnoozePresets,
} from "./useThreadList";
import { useSidebarRowThreadKey } from "./useSidebarRowThreadKey";
import { useThreadJumpShortcuts } from "../keyboard/threadKeyboardShortcuts";
import { requestThreadMessageJump } from "./threadMessageJump";
import { useThreadListSearchMatches } from "./useThreadListSearchMatches";
import { perfProbe } from "../development/perf-probe-hooks";
import {
  captureHomeFirstScreenSnapshot,
  homeFirstScreenFilterKey,
  homeFirstScreenSignature,
  readHomeBootFirstScreenSync,
} from "../home/home-boot-snapshot";
import { markHomeFirstPaintReady, useHomeFirstPaintReady } from "../home/home-first-paint-gate";
import {
  holdLaunchSplashForHomeRows,
  markLaunchSplashHomeBootSnapshotRowsRendered,
  usePostSplashReady,
} from "../home/home-launch-splash";
import { useHomeListOptions } from "../home/home-list-options";
import {
  buildHomeListFilterMenuItems,
  homeListFilterEnvironments,
} from "../home/home-list-filter-menu";
import {
  buildHomeProjectScopes,
  resolveHomeProjectFilterScope,
  sortHomeProjectScopes,
} from "../home/homeThreadList";
import { createSwipeRowActivation } from "../home/swipe-row-activation";
import { SwipeableScrollGateProvider, useSwipeableScrollGate } from "../home/thread-swipe-actions";
import { usePendingTaskListActions } from "../home/usePendingTaskListActions";
import { useThreadListActions } from "../home/useThreadListActions";
import { useFabScroll } from "../home/FabScrollContext";
import { WorkspaceListHeader } from "../layout/workspace/WorkspaceListHeader";
import { WorkspaceSidebarColumn } from "../layout/workspace/WorkspaceSidebarColumn";
import { useThreadRowLayout, useThreadSwipes } from "./thread-row-layout";
import {
  renderThreadListProjectFolderRow,
  ThreadListGroupHeader,
  ThreadListPendingRow,
  ThreadListRow,
  ThreadListSettledShelfHeader,
  ThreadListShowMoreRow,
  ThreadListSnoozedShelfHeader,
  ThreadListWorkingShelfHeader,
} from "./thread-list-items";
import { useThreadRowProviderInstanceResolver } from "./thread-provider-instance";
import type { ThreadPrPresentation } from "../../state/thread-pr-presentation";

import {
  isThreadListRowItem,
  threadListRowsAreEqual,
  THREAD_LIST_SETTLED_INITIAL_COUNT,
  THREAD_LIST_SETTLED_PAGE_COUNT,
  type ThreadListRowItem,
} from "./threadList";
import {
  insertThreadListShelfSpacer,
  ThreadListShelfSpacer,
  useThreadListShelfAnchor,
  type ThreadListShelfSpacerItem,
} from "./thread-list-shelf-anchor";
import { useThreadListScrollAnchor } from "./thread-list-scroll-anchor";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { RecentSearchList } from "../home/RecentSearchList";
import { useRememberThreadSearch } from "../home/useThreadSearchHistory";
import { NativeWorkspaceTabActivityContext } from "../../native/v5-workspace-context";
import { useThreadListSelection } from "./ThreadListSelectionBar";

type SidebarListItem =
  | ThreadListRowItem
  | ThreadListShelfSpacerItem
  | {
      readonly type: "list-show-more";
      readonly key: string;
      readonly hiddenCount: number;
      readonly state?: "loading" | "failed";
    };

interface ThreadNavigationSidebarProps {
  readonly width: number;
  readonly visible: boolean;
  readonly selectedThreadKey: string | null;
  readonly onOpenPlayground: () => void;
  readonly onOpenSettings: () => void;
  readonly onOpenEnvironmentSettings: () => void;
  readonly onNewThreadOnBranch: (thread: EnvironmentThreadShell) => void;
  readonly onNewThreadInProject: (project: EnvironmentProject) => void;
  readonly onOpenPendingTask: (pendingTask: PendingNewTask) => void;
  readonly onSearchQueryChange: (query: string) => void;
  readonly onOpenThread: import("../home/HostPressurePill").OpenThread;
  readonly onSelectThread: (thread: EnvironmentThreadShell) => void;
  readonly onOpenThreadPullRequests: (
    thread: EnvironmentThreadShell,
    pr: ThreadPrPresentation,
  ) => void;
  readonly onRequestVisibility: () => void;
  readonly searchQuery: string;
}

export function ThreadNavigationSidebar(props: ThreadNavigationSidebarProps) {
  return (
    <WorkspaceSidebarColumn width={props.width}>
      <ThreadNavigationSidebarPane {...props} />
    </WorkspaceSidebarColumn>
  );
}

function ThreadNavigationSidebarPane(props: ThreadNavigationSidebarProps) {
  const gt = useGT();
  const rememberSearch = useRememberThreadSearch();
  const [searchActive, setSearchActive] = useState(false);
  const rowLayout = useThreadRowLayout();
  const threadSwipes = useThreadSwipes();
  const messages = useMessages();
  const floatingTabsEnabled = useAndroidFloatingTabs();
  const { themeVariables: materialTheme } = useAppearancePreferences();
  const drawerColor = materialTheme["--color-drawer"];

  const insets = useSafeAreaInsets();

  const { fabSize } = useAndroidControlSizing();
  const projects = useProjects();
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const barInset = useBarInset();
  const workspace = useWorkspaceTabControls();
  const searching = props.searchQuery.trim().length > 0;
  const threads = useAtomValue(
    searching
      ? environmentThreadShells.liveNavigationThreadShellsAtom
      : steadyNavigationThreadShellsAtom,
  );
  const [selection, setSelection] = useState<ThreadSelectionState>(IDLE_THREAD_SELECTION);
  const threadListActions = useThreadListActions();
  const rowPermissionsByEnvironmentId = useAtomValue(threadRowPermissionsAtom);
  const selectedThreadKey = useSidebarRowThreadKey(props.selectedThreadKey);
  const { environments: workspaceEnvironments, state: catalogState } = useWorkspaceState();
  const { savedConnectionsById } = useSavedRemoteConnections();
  const openSwipeableRef = useRef<SwipeableMethods | null>(null);
  const listRef = useRef<LegendListRef>(null);
  const activationTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const rowsCommittedMarkedRef = useRef(false);
  const rowsLoadedMarkedRef = useRef(false);
  const lastPersistedSnapshotSigRef = useRef<string | null>(null);
  const sidebarScrollGesture = useNativeGesture();
  const {
    archiveThread,
    confirmDeleteThread,
    settleThread,
    snoozeThread,
    unsnoozeThread,
    unsettleThread,
    pinThread,
    unpinThread,
    setThreadAutoSettle,
    moveThread,
    renameThread,
    regenerateThreadTitle,
  } = threadListActions;
  const pendingTasks = usePendingNewTasks();
  const launchingThreads = useLaunchingThreads(threads);
  const activeNewTask = useActiveNewTask();
  const queuedThreadKeys = useQueuedThreadKeys();
  const selectDetail = useSelectWorkspaceDetail();
  const { confirmDeletePendingTask } = usePendingTaskListActions((params) =>
    selectDetail({ name: "Thread", params }),
  );
  const listEnvironments = useAtomValue(threadListEnvironmentsAtom);
  const environments = homeListFilterEnvironments(
    workspaceEnvironments,
    listEnvironments.machineByEnvironmentId,
  );
  const availableEnvironmentIds = new Set(
    environments.map((environment) => environment.environmentId),
  );
  const { options, requestedOptions, setSelectedEnvironmentId, setSelectedProjectKey } =
    useHomeListOptions(availableEnvironmentIds);
  const shellCachesRead = useAtomValue(shellCachesReadAtom);
  const firstPaintReady = useHomeFirstPaintReady();
  const postSplashReady = usePostSplashReady();
  const hasSearchQuery = props.searchQuery.trim().length > 0;
  const requestedFilterKey = homeFirstScreenFilterKey(
    requestedOptions.selectedEnvironmentId,
    requestedOptions.selectedProjectKey,
  );
  // Hydrate Frame-1 rows synchronously from the persisted boot snapshot while SQLite shell caches
  // are still loading so Android and sidebar launches show real top threads on Frame 1.
  const bootFirstScreen =
    !shellCachesRead && launchingThreads.length === 0 && !hasSearchQuery
      ? readHomeBootFirstScreenSync(requestedFilterKey)
      : null;
  const usingBootFirstScreen = bootFirstScreen !== null;
  const effectiveThreads = bootFirstScreen ? bootFirstScreen.threads : launchingThreads;
  const effectiveProjects =
    bootFirstScreen && projects.length === 0 ? bootFirstScreen.projects : projects;
  const searchEnvironmentIds =
    options.selectedEnvironmentId === null
      ? workspaceEnvironments
          .filter((environment) => environment.connectionState === "connected")
          .map((environment) => environment.environmentId)
      : workspaceEnvironments.some(
            (environment) =>
              environment.environmentId === options.selectedEnvironmentId &&
              environment.connectionState === "connected",
          )
        ? [options.selectedEnvironmentId]
        : [];
  const projectScopes = buildHomeProjectScopes(
    {
      projects: effectiveProjects,
      environmentId: options.selectedEnvironmentId,
      projectGroupingMode: options.projectGroupingMode,
    },
    messages,
  );
  const projectFilterOptions = pickableProjectGroups(
    firstPaintReady
      ? sortHomeProjectScopes({
          scopes: projectScopes,
          threads: effectiveThreads,
          pendingTasks: [],
          projectSortOrder: "updated_at",
        })
      : projectScopes,
  ).map((scope) => ({
    key: scope.key,
    label: scope.title,
  }));
  const projectTitleByProjectKey = new Map(
    projectScopes.flatMap((scope) =>
      scope.projectRefs.map(
        (projectRef) =>
          [scopedProjectKey(projectRef.environmentId, projectRef.projectId), scope.title] as const,
      ),
    ),
  );
  const selectedProjectScope = resolveHomeProjectFilterScope(
    projectScopes,
    effectiveProjects,
    options,
  );
  const threadSearch = useThreadSearch(
    searchEnvironmentIds,
    props.searchQuery,
    selectedProjectScope === null
      ? {}
      : {
          projectIdsByEnvironment: groupProjectIdsByEnvironment(selectedProjectScope.projectRefs),
        },
  );
  // This map reaches LegendList's extraData, which re-renders every row whenever it changes
  // identity; the hook keeps it stable.
  const threadSearchMatchByKey = useThreadListSearchMatches(effectiveThreads, threadSearch);
  const selectedProjectKey = selectedProjectScope?.key ?? null;
  const projectByKey = new Map<string, EnvironmentProject>();
  for (const project of effectiveProjects) {
    projectByKey.set(scopedProjectKey(project.environmentId, project.id), project);
  }

  const [noticeClearance, setNoticeClearance] = useState(0);
  const [settledVisibleCount, setSettledVisibleCount] = useState(THREAD_LIST_SETTLED_INITIAL_COUNT);
  const listActive = tabActive && props.visible;
  const settledResetKey = `${options.selectedEnvironmentId ?? "all"}:${selectedProjectKey ?? "all"}:${props.searchQuery.trim()}`;
  const [lastSettledResetKey, setLastSettledResetKey] = useState(settledResetKey);
  const resetSelection = lastSettledResetKey !== settledResetKey;
  if (resetSelection) {
    setLastSettledResetKey(settledResetKey);
    setSettledVisibleCount(THREAD_LIST_SETTLED_INITIAL_COUNT);
  }
  const effectiveSelection =
    (resetSelection || !listActive) && selection.active ? exitThreadSelection() : selection;
  if (effectiveSelection !== selection) {
    setSelection(effectiveSelection);
  }
  const projectIconFallbacksByKey = homeProjectIconFallbacksByKey(projectScopes);
  const showMoreSettled = () =>
    setSettledVisibleCount((count) => count + THREAD_LIST_SETTLED_PAGE_COUNT);
  const {
    loaded: shelfPreferencesLoaded,
    settledShelfExpanded,
    snoozedShelfExpanded,
    workingShelfEnabled,
    workingShelfExpanded,
    boringSidebarEnabled,
    collapsedProjectFolderKeys,
    toggledGroupKeys,
    toggleThreadGroup,
    toggleSettledShelf,
    toggleSnoozedShelf,
    toggleWorkingShelf,
    toggleProjectFolder,
  } = useThreadListShelfPreferences();
  const [readListedThreadGroups] = useState(createListedThreadGroupsCache);
  const listedThreadGroups = readListedThreadGroups(launchingThreads);
  const {
    projectFolders,
    scopeByKey: folderScopeByKey,
    preferredProjectKey: preferredFolderProjectKey,
    toggleShowAll: toggleProjectFolderShowAll,
    resolveNewThreadProject,
  } = useThreadListProjectFolders({
    enabled: boringSidebarEnabled,
    projectScopes,
    threads: launchingThreads,
    filterScope: selectedProjectScope,
    collapsedKeys: collapsedProjectFolderKeys,
    selectedThreadKey,
  });
  const now = useThreadListNow(threads);
  const {
    providersByEnvironmentId,
    machineByEnvironmentId,
    settlementEnvironmentIds,
    snoozeEnvironmentIds,
    snoozePresetsByEnvironmentId,
    pinningEnvironmentIds,
    autoSettleOptOutEnvironmentIds,
    pinReorderEnvironmentIds,
    activeReorderEnvironmentIds,
    titleRegenerationEnvironmentIds,
  } = listEnvironments;
  const effectiveSettlementEnvironmentIds =
    bootFirstScreen && settlementEnvironmentIds.size === 0
      ? bootFirstScreen.settlementEnvironmentIds
      : settlementEnvironmentIds;
  const { locale: snoozeMenuLocale, presetsByEnvironment: resolvedSnoozePresets } =
    useThreadListSnoozePresets(snoozePresetsByEnvironmentId, now);
  const resolveProviderInstance = useThreadRowProviderInstanceResolver(providersByEnvironmentId);
  const pendingOrder = usePendingThreadOrder();
  const {
    layout: threadListLayout,
    items: threadListItems,
    contentOnlyThreadKeys,
    olderSettledShelf,
    olderSettledFailed,
  } = useThreadList({
    projectFolders,
    threads: launchingThreads,
    pendingTasks,
    environmentId: options.selectedEnvironmentId,
    projectRefs: selectedProjectScope === null ? null : selectedProjectScope.projectRefs,
    searchQuery: props.searchQuery,
    searchMatches: threadSearchMatchByKey,
    settlementEnvironmentIds: effectiveSettlementEnvironmentIds,
    snoozeEnvironmentIds,
    pinReorderEnvironmentIds,
    activeReorderEnvironmentIds,
    queuedThreadKeys,
    settledLimit: settledVisibleCount,
    now,
    pendingOrder,
    shelfPreferencesLoaded,
    workingShelfEnabled,
    workingShelfExpanded,
    snoozedShelfExpanded,
    settledShelfExpanded,
    selectedThreadKey,
    toggledGroupKeys,
  });
  const visibleThreads = threadListItems.flatMap((item) =>
    item.type === "list-thread" ? [item.item.thread] : [],
  );
  const { selectionMode, selectedThreadKeys, startSelection, toggleSelection, selectionBar } =
    useThreadListSelection({
      selection: effectiveSelection,
      onSelectionChange: setSelection,
      visibleThreads,
      active: listActive,
      now,
      listEnvironments,
      rowPermissionsByEnvironmentId,
      resolvedSnoozePresets,
      queuedThreadKeys,
      actions: threadListActions,
      onBeforeEnterSelection: () => openSwipeableRef.current?.close(),
    });
  const baseListItems: readonly Exclude<SidebarListItem, ThreadListShelfSpacerItem>[] =
    settledShelfExpanded && threadListLayout.hiddenSettledCount > 0
      ? [
          ...threadListItems,
          {
            type: "list-show-more",
            key: "list-show-more",
            hiddenCount: threadListLayout.hiddenSettledCount,
            ...(olderSettledShelf.loading
              ? { state: "loading" as const }
              : olderSettledFailed
                ? { state: "failed" as const }
                : {}),
          },
        ]
      : threadListItems;
  const listItems: readonly SidebarListItem[] = insertThreadListShelfSpacer(baseListItems);
  const iosListPaddingBottom = Math.max(noticeClearance, Math.max(insets.bottom, 16) + 16);
  const androidListPaddingBottom = Math.max(
    // The list ends this inset above the bottom the notice measures from.
    noticeClearance - insets.bottom,
    floatingTabsEnabled
      ? (workspace?.bottomClearance ??
          insets.bottom + FLOATING_TABS.bottom + FLOATING_TABS.edge + fabSize) - insets.bottom
      : 16,
  );
  const shelfAnchor = useThreadListShelfAnchor({
    listRef,
    listMounted: Platform.OS === "ios" || listItems.length > 0,
    estimatedItemSize: 64,
    nativeTopInset: Platform.OS === "ios" ? barInset : 0,
    paddingBottom: Platform.OS === "ios" ? iosListPaddingBottom : androidListPaddingBottom,
    hasShelves: listItems !== baseListItems,
  });
  const { bindContainer, maintainVisibleContentPosition } = useThreadListScrollAnchor(
    listItems,
    tabActive &&
      props.visible &&
      !searching &&
      pendingOrder === null &&
      activeNewTask === null &&
      shelfPreferencesLoaded,
    options.selectedEnvironmentId,
    selectedProjectKey,
    () => listRef.current?.getState(),
  );

  const handleSwipeableWillOpen = (methods: SwipeableMethods) => {
    if (openSwipeableRef.current !== methods) {
      openSwipeableRef.current?.close();
      openSwipeableRef.current = methods;
    }
  };
  const handleSwipeableClose = (methods: SwipeableMethods) => {
    if (openSwipeableRef.current === methods) {
      openSwipeableRef.current = null;
    }
  };
  // Destructure callback props; capturing all props would invalidate these row-closing handlers on unrelated changes.
  const { onSelectThread, onOpenThreadPullRequests, onNewThreadInProject, searchQuery } = props;
  // A row listed for a message match opens the thread at that message, by
  // tap or by shortcut.
  const handleSelectThread = (thread: EnvironmentThreadShell) => {
    const key = threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id });
    const messageId = contentOnlyThreadKeys.has(key)
      ? threadSearchMatchByKey.get(key)?.messageId
      : undefined;
    if (messageId) {
      requestThreadMessageJump(scopedThreadKey(thread.environmentId, thread.id), messageId);
    }
    rememberSearch(searchQuery);
    onSelectThread(thread);
    openSwipeableRef.current?.close();
  };
  const handleOpenThreadPullRequests = (
    thread: EnvironmentThreadShell,
    pr: ThreadPrPresentation,
  ) => {
    onOpenThreadPullRequests(thread, pr);
    openSwipeableRef.current?.close();
  };
  const handleScrollBeginDrag = () => {
    openSwipeableRef.current?.close();
  };
  const onFabScroll = useFabScroll();
  const [swipeRowActivation] = useState(createSwipeRowActivation);
  const activateVisibleRows = useCallback(
    (rows: ReadonlyArray<SidebarListItem>) => {
      const state = listRef.current?.getState();
      if (state === undefined || !(state.end >= 0)) return;
      swipeRowActivation.activate(
        rows.slice(Math.max(0, state.start - 2), state.end + 3).map((row) => row.key),
      );
    },
    [swipeRowActivation],
  );
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- clears any pending scroll-settle swipe-row activation timer on unmount
  useEffect(
    () => () => {
      clearTimeout(activationTimerRef.current);
    },
    [],
  );
  const handleListScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    onFabScroll?.(event);
    clearTimeout(activationTimerRef.current);
    activationTimerRef.current = setTimeout(
      () => activateVisibleRows(listRef.current?.getState().data ?? []),
      200,
    );
  };
  const trackListTouches = (event: GestureResponderEvent, started: boolean) => {
    const { changedTouches, touches } = event.nativeEvent;
    swipeRowActivation.trackTouches(
      started ? changedTouches.map((touch) => String(touch.identifier)) : [],
      touches.map((touch) => String(touch.identifier)),
    );
  };
  const { swipeEnabled, scrollGateHandlers } = useSwipeableScrollGate({
    onScroll: handleListScroll,
    onScrollBeginDrag: handleScrollBeginDrag,
  });

  const hasRowsToLayOut = props.visible && listItems.length > 0;
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- holds the native launch splash until visible Home/sidebar rows finish initial layout
  useLayoutEffect(() => {
    if (!hasRowsToLayOut) return undefined;
    if (!rowsCommittedMarkedRef.current) {
      rowsCommittedMarkedRef.current = true;
      perfProbe?.mark("home-rows-committed");
    }
    if (usingBootFirstScreen) {
      markLaunchSplashHomeBootSnapshotRowsRendered();
    }
    return holdLaunchSplashForHomeRows();
  }, [hasRowsToLayOut, usingBootFirstScreen]);
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- guarantees the post-first-paint gate opens even when the settled list is empty or onLoad does not fire
  useEffect(() => {
    if (firstPaintReady) return;
    if (!hasRowsToLayOut && shellCachesRead) {
      markHomeFirstPaintReady();
      return;
    }
    const timer = setTimeout(markHomeFirstPaintReady, FIRST_PAINT_SAFETY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [firstPaintReady, hasRowsToLayOut, shellCachesRead]);
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- activates visible swipe gestures once post-first-paint settles so Frame 1 mounts zero ReanimatedSwipeable GestureDetectors
  useEffect(() => {
    if (!firstPaintReady || listItems.length === 0) return;
    activateVisibleRows(listItems);
  }, [activateVisibleRows, firstPaintReady, listItems]);
  const [layoutAnimationsEnabled, setLayoutAnimationsEnabled] = useState(false);
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- defers Reanimated itemLayoutAnimation until post-splash boot and shell hydration settle so UpdateLayoutAnimations/runOnUISync never runs mid-reopen
  useEffect(() => {
    if (layoutAnimationsEnabled || !postSplashReady || !firstPaintReady || !shellCachesRead) {
      return;
    }
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const scheduleTimeout = () => {
      timeoutId = setTimeout(() => {
        timeoutId = null;
        setLayoutAnimationsEnabled(true);
      }, LAYOUT_ANIMATIONS_IDLE_SETTLE_MS);
    };
    const frameId =
      typeof requestAnimationFrame === "function" ? requestAnimationFrame(scheduleTimeout) : null;
    if (frameId === null) scheduleTimeout();
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      if (timeoutId !== null) clearTimeout(timeoutId);
    };
  }, [firstPaintReady, layoutAnimationsEnabled, postSplashReady, shellCachesRead]);
  const activeFilterKey = homeFirstScreenFilterKey(
    options.selectedEnvironmentId,
    selectedProjectKey,
  );
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- persists the top-20 Home/sidebar rows into the synchronous SQLite boot snapshot once first paint and shell caches settle
  useEffect(() => {
    if (!firstPaintReady || !shellCachesRead || usingBootFirstScreen || hasSearchQuery) return;
    if (
      threadListItems.length === 0 &&
      (!props.visible ||
        catalogState.isLoadingConnections ||
        catalogState.hasPendingShellSnapshot ||
        catalogState.hasSyncingConnectedEnvironment ||
        (catalogState.hasConnections && !catalogState.hasLoadedShellSnapshot))
    ) {
      return;
    }
    const snapshot = captureHomeFirstScreenSnapshot({
      filterKey: activeFilterKey,
      items: threadListItems,
      layout: threadListLayout,
      projectByKey,
      settlementEnvironmentIds,
    });
    const signature = homeFirstScreenSignature(snapshot);
    if (signature === lastPersistedSnapshotSigRef.current) return;
    lastPersistedSnapshotSigRef.current = signature;
    const isInitialCapture = (readBootSnapshotSync()?.homeFirstScreen?.rows.length ?? 0) === 0;
    updateBootSnapshot({ homeFirstScreen: snapshot });
    if (isInitialCapture && snapshot.rows.length > 0) {
      flushBootSnapshotSync();
    }
  }, [
    activeFilterKey,
    catalogState.hasConnections,
    catalogState.hasLoadedShellSnapshot,
    catalogState.hasPendingShellSnapshot,
    catalogState.hasSyncingConnectedEnvironment,
    catalogState.isLoadingConnections,
    firstPaintReady,
    hasSearchQuery,
    lastPersistedSnapshotSigRef,
    projectByKey,
    props.visible,
    settlementEnvironmentIds,
    shellCachesRead,
    threadListItems,
    threadListLayout,
    usingBootFirstScreen,
  ]);

  // Recycle equality needs project/search data for titles and favicons; keep the minute clock on items to limit updates.
  const listExtraData = {
    preferredFolderProjectKey,
    snoozeMenuLocale,
    activeNewTask,
    selectedThreadKey: selectedThreadKey ?? "",
    projectByKey,
    projectTitleByProjectKey,
    savedConnectionsById,
    listEnvironments,
    threadSearchMatchByKey,
    rowLayout,
    threadSwipes,
    listedThreadGroups,
  };
  useThreadJumpShortcuts(threadListItems, handleSelectThread, props.onOpenPendingTask);
  const sidebarItemsAreEqual = (previous: SidebarListItem, item: SidebarListItem): boolean => {
    if (previous.type === "list-shelf-spacer" && item.type === "list-shelf-spacer") {
      return true;
    }
    if (isThreadListRowItem(previous) && isThreadListRowItem(item)) {
      return threadListRowsAreEqual(previous, item);
    }
    if (previous.type === "list-show-more" && item.type === "list-show-more") {
      return previous.hiddenCount === item.hiddenCount && previous.state === item.state;
    }
    return false;
  };
  const renderListItem = ({ item }: { readonly item: SidebarListItem }) => {
    switch (item.type) {
      case "list-shelf-spacer":
        return <ThreadListShelfSpacer store={shelfAnchor.store} />;
      case "list-pending": {
        const pendingScopeKey = scopedProjectKey(
          item.pendingTask.environmentId,
          item.pendingTask.projectId,
        );
        return (
          <ThreadListPendingRow
            pendingTask={item.pendingTask}
            rowLayout={rowLayout}
            selected={
              activeNewTask?.pendingKey === item.pendingTask.key ||
              (item.pendingTask.kind === "pending" &&
                scopedThreadKey(
                  item.pendingTask.environmentId,
                  item.pendingTask.message.threadId,
                ) === selectedThreadKey)
            }
            projectIconFallbacks={projectIconFallbacksByKey.get(pendingScopeKey)}
            project={projectByKey.get(pendingScopeKey) ?? null}
            environmentLabel={
              Object.keys(savedConnectionsById).length > 1
                ? (savedConnectionsById[item.pendingTask.environmentId]?.environmentLabel ?? null)
                : null
            }
            environmentMachine={machineByEnvironmentId.get(item.pendingTask.environmentId)}
            pane="sidebar"
            showPendingDivider={item.showPendingDivider}
            onSelectPendingTask={props.onOpenPendingTask}
            onDeletePendingTask={confirmDeletePendingTask}
            fullSwipeWidth={props.width - 20}
            onSwipeableClose={handleSwipeableClose}
            onSwipeableWillOpen={handleSwipeableWillOpen}
            simultaneousSwipeGesture={sidebarScrollGesture}
          />
        );
      }
      case "list-thread": {
        const thread = item.item.thread;
        const threadKey = scopedThreadKey(thread.environmentId, thread.id);
        const scopeKey = scopedProjectKey(thread.environmentId, thread.projectId);
        const rowPermissions =
          rowPermissionsByEnvironmentId.get(thread.environmentId) ?? DEFAULT_THREAD_ROW_PERMISSIONS;
        return (
          <ThreadListRow
            threadSwipes={threadSwipes}
            rowLayout={rowLayout}
            selectionMode={selectionMode}
            multiSelected={selectedThreadKeys.has(threadKey)}
            onStartMultiSelect={startSelection}
            onToggleMultiSelect={toggleSelection}
            onNewThreadOnBranch={props.onNewThreadOnBranch}
            thread={thread}
            variant={item.item.variant}
            outline={item.item.outline}
            groupEnd={item.item.groupEnd}
            groupActive={item.item.groupActive}
            canGroupThreads={rowPermissions.canGroupThreads}
            threadGroups={listedThreadGroups}
            hasQueuedMessages={item.hasQueuedMessages}
            snoozed={item.item.snoozed}
            pinned={item.item.pinned}
            wokeAt={item.item.wokeAt}
            snoozePresetMinute={item.snoozePresetMinute}
            resolvedSnoozePresets={
              item.snoozePresetMinute === undefined
                ? undefined
                : resolvedSnoozePresets.get(thread.environmentId)
            }
            snoozeWakeLabelText={item.snoozeWakeLabelText}
            timeLabel={item.timeLabel}
            projectIconFallbacks={projectIconFallbacksByKey.get(scopeKey)}
            project={projectByKey.get(scopeKey) ?? null}
            providerInstance={resolveProviderInstance(thread)}
            providers={providersByEnvironmentId.get(thread.environmentId)}
            environmentLabel={
              Object.keys(savedConnectionsById).length > 1
                ? (savedConnectionsById[thread.environmentId]?.environmentLabel ?? null)
                : null
            }
            environmentMachine={machineByEnvironmentId.get(thread.environmentId)}
            searchMatch={
              // Only rows listed for their messages show one and open at it.
              contentOnlyThreadKeys.has(
                threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
              )
                ? threadSearchMatchByKey.get(
                    threadSearchMatchKey({
                      environmentId: thread.environmentId,
                      threadId: thread.id,
                    }),
                  )
                : undefined
            }
            searchQuery={threadSearch.query}
            pane="sidebar"
            selected={
              !activeNewTask &&
              scopedThreadKey(thread.environmentId, thread.id) === selectedThreadKey
            }
            fullSwipeWidth={props.width - 20}
            onSelectThread={handleSelectThread}
            onOpenThreadPullRequests={handleOpenThreadPullRequests}
            onDeleteThread={confirmDeleteThread}
            onArchiveThread={archiveThread}
            onRenameThread={renameThread}
            onRegenerateThreadTitle={regenerateThreadTitle}
            titleRegenerationSupported={titleRegenerationEnvironmentIds.has(thread.environmentId)}
            settlementSupported={settlementEnvironmentIds.has(thread.environmentId)}
            onSettleThread={settleThread}
            snoozeSupported={snoozeEnvironmentIds.has(thread.environmentId)}
            snoozePresets={snoozePresetsByEnvironmentId.get(thread.environmentId)}
            pinningSupported={pinningEnvironmentIds.has(thread.environmentId)}
            autoSettleOptOutSupported={autoSettleOptOutEnvironmentIds.has(thread.environmentId)}
            reorderSupported={
              item.item.pinned
                ? pinReorderEnvironmentIds.has(thread.environmentId)
                : !workingShelfEnabled && activeReorderEnvironmentIds.has(thread.environmentId)
            }
            canMoveUp={item.canMoveUp}
            canMoveDown={item.canMoveDown}
            onSnoozeThread={snoozeThread}
            onUnsnoozeThread={unsnoozeThread}
            onUnsettleThread={unsettleThread}
            onPinThread={pinThread}
            onUnpinThread={unpinThread}
            onSetThreadAutoSettle={setThreadAutoSettle}
            onMoveThread={moveThread}
            canOperateThread={rowPermissions.canOperateThread}
            triageOnly={rowPermissions.triageOnly}
            canShareWithGuest={rowPermissions.canShareWithGuest}
            canMoveThreads={rowPermissions.canMoveThreads}
            onSwipeableClose={handleSwipeableClose}
            onSwipeableWillOpen={handleSwipeableWillOpen}
            activationKey={item.key}
            simultaneousSwipeGesture={sidebarScrollGesture}
          />
        );
      }
      case "list-group":
        return (
          <ThreadListGroupHeader
            heading={item.heading}
            sharedWakeLabelText={item.sharedWakeLabelText}
            canEdit={item.heading.environmentIds.every(
              (id) => rowPermissionsByEnvironmentId.get(id)?.canOperateThread === true,
            )}
            onToggle={toggleThreadGroup}
            pane="sidebar"
          />
        );
      case "list-project-folder":
      case "list-project-folder-more":
        return renderThreadListProjectFolderRow({
          item,
          scopeByKey: folderScopeByKey,
          resolveNewThreadProject: (scope) =>
            resolveNewThreadProject(
              scope,
              (id) => rowPermissionsByEnvironmentId.get(id)?.canOperateThread ?? false,
            ),
          onNewThreadInProject,
          onToggle: toggleProjectFolder,
          onToggleShowAll: toggleProjectFolderShowAll,
          pane: "sidebar",
        });
      case "list-working-shelf":
        return (
          <ThreadListWorkingShelfHeader
            count={item.count}
            disabled={item.disabled}
            expanded={item.expanded}
            onToggle={toggleWorkingShelf}
            pane="sidebar"
          />
        );
      case "list-snoozed-shelf":
        return (
          <ThreadListSnoozedShelfHeader
            count={item.count}
            disabled={item.disabled}
            expanded={item.expanded}
            onToggle={toggleSnoozedShelf}
            pane="sidebar"
          />
        );
      case "list-settled-shelf":
        return (
          <ThreadListSettledShelfHeader
            count={item.count}
            disabled={item.disabled}
            expanded={item.expanded}
            onToggle={toggleSettledShelf}
            pane="sidebar"
          />
        );
      case "list-show-more":
        return (
          <ThreadListShowMoreRow
            pane="sidebar"
            hiddenCount={item.hiddenCount}
            {...(item.state === undefined ? {} : { state: item.state })}
            onPress={() =>
              showMoreOlderSettled(olderSettledShelf, olderSettledFailed, showMoreSettled)
            }
          />
        );
    }
  };
  const header = (
    <WorkspaceListHeader
      accessibilityLabel={gt("{appName}, Threads", { appName: "Tempo" })}
      onOpenEnvironments={props.onOpenEnvironmentSettings}
      onOpenSettings={props.onOpenSettings}
      search={{
        value: props.searchQuery,
        onChangeText: props.onSearchQueryChange,
        onActiveChange: setSearchActive,
        placeholder: gt("Search", { $context: "search field placeholder" }),
        accessibilityLabel: gt("Search threads"),
      }}
      filter={{
        customized: options.selectedEnvironmentId !== null || selectedProjectKey !== null,
        items: buildHomeListFilterMenuItems(
          {
            environments,
            projects: projectFilterOptions,
            selectedEnvironmentId: options.selectedEnvironmentId,
            selectedProjectKey,
            onEnvironmentChange: setSelectedEnvironmentId,
            onOpenPlayground: props.onOpenPlayground,
            onProjectChange: setSelectedProjectKey,
          },
          messages,
        ),
      }}
      sidebar={{
        width: props.width,
        visible: props.visible,
        onRequestVisibility: props.onRequestVisibility,
      }}
    />
  );
  const showAddEnvironment =
    !catalogState.isLoadingConnections &&
    !catalogState.hasReadyEnvironment &&
    !catalogState.hasConnectingEnvironment;
  const listEmpty = (
    <View>
      <Text
        className={
          Platform.OS === "android"
            ? "px-4 py-4 text-center text-sm text-drawer-foreground-muted"
            : "px-2 py-4 text-sm text-drawer-foreground-muted"
        }
      >
        {catalogState.isLoadingConnections
          ? gt("Loading threads…")
          : showAddEnvironment
            ? gt("No environments connected")
            : props.searchQuery.trim().length > 0
              ? threadSearch.isPending
                ? gt("Searching thread messages…")
                : threadSearch.failed
                  ? gt("Couldn't search thread messages")
                  : gt("No matching threads")
              : selectedProjectScope !== null
                ? gt("No threads in {project}", { project: selectedProjectScope.title })
                : gt("No threads yet")}
      </Text>
      {showAddEnvironment ? (
        <View className={Platform.OS === "android" ? "self-center" : "px-2"}>
          <Button
            tone="primary"
            size="compact"
            icon="plus"
            label={gt("Add environment")}
            onPress={props.onOpenEnvironmentSettings}
          />
        </View>
      ) : null}
    </View>
  );

  const handleListLoad = () => {
    shelfAnchor.sync();
    if (!rowsLoadedMarkedRef.current) {
      rowsLoadedMarkedRef.current = true;
      perfProbe?.mark("home-rows-loaded");
    }
    settleLaunchSplashHomeRows();
    if (firstPaintReady) activateVisibleRows(listItems);
  };

  const recentSearchesOverlay = (
    <RecentSearchList
      active={searchActive && !searching}
      onSelect={props.onSearchQueryChange}
      surface="drawer"
      contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
      contentContainerStyle={{
        paddingTop: 6,
        paddingBottom: Platform.OS === "ios" ? iosListPaddingBottom : androidListPaddingBottom,
      }}
    />
  );

  if (Platform.OS === "ios") {
    return (
      <>
        {header}
        <View ref={bindContainer} className="flex-1">
          <ThreadPrDemandProvider visible={props.visible && firstPaintReady}>
            <HomeFirstPaintReadyContext value={firstPaintReady}>
              <SwipeableScrollGateProvider enabled={swipeEnabled}>
                <GestureDetector gesture={sidebarScrollGesture}>
                  <AnimatedLegendList
                    ref={listRef}
                    onLayout={shelfAnchor.sync}
                    onLoad={handleListLoad}
                    onTouchStart={(event) => trackListTouches(event, true)}
                    onTouchEnd={(event) => trackListTouches(event, false)}
                    onTouchCancel={(event) => trackListTouches(event, false)}
                    renderScrollComponent={NativeScrollView}
                    itemLayoutAnimation={THREAD_LIST_ROW_LAYOUT}
                    data={listItems}
                    drawDistance={500}
                    estimatedItemSize={64}
                    maintainVisibleContentPosition={maintainVisibleContentPosition}
                    extraData={listExtraData}
                    getItemType={(item) =>
                      item.type === "list-thread" ? `list-thread:${item.item.variant}` : item.type
                    }
                    itemsAreEqual={sidebarItemsAreEqual}
                    keyExtractor={(item) => item.key}
                    renderItem={renderListItem}
                    automaticallyAdjustsScrollIndicatorInsets
                    // The column lays the list under its bar, glass or solid; UIKit insets it past both.
                    contentInsetAdjustmentBehavior="automatic"
                    contentContainerStyle={[
                      styles.threadListContent,
                      {
                        paddingBottom: iosListPaddingBottom,
                        paddingTop: 6,
                      },
                    ]}
                    keyboardDismissMode="on-drag"
                    keyboardShouldPersistTaps="handled"
                    {...scrollGateHandlers}
                    recycleItems
                    scrollEventThrottle={16}
                    showsVerticalScrollIndicator={false}
                    style={styles.threadList}
                    ListEmptyComponent={listEmpty}
                  />
                </GestureDetector>
              </SwipeableScrollGateProvider>
            </HomeFirstPaintReadyContext>
          </ThreadPrDemandProvider>
          {recentSearchesOverlay}
          <ThreadUndoNotice
            onOpenThread={props.onOpenThread}
            visible={props.visible}
            onClearanceChange={setNoticeClearance}
            selectionBar={selectionBar}
          />
        </View>
      </>
    );
  }

  // Android: the bar floats below the list.
  return (
    <View testID="thread-navigation-sidebar" className="flex-1 bg-header">
      <View
        className="flex-1"
        style={{
          marginHorizontal: 4,
          paddingBottom: insets.bottom,
          backgroundColor: drawerColor,
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          overflow: "hidden",
        }}
      >
        {listItems.length === 0 ? (
          <View className="flex-1 items-center justify-center">{listEmpty}</View>
        ) : (
          <ThreadPrDemandProvider visible={props.visible && firstPaintReady}>
            <HomeFirstPaintReadyContext value={firstPaintReady}>
              <SwipeableScrollGateProvider enabled={swipeEnabled}>
                <GestureDetector gesture={sidebarScrollGesture}>
                  {/* oxlint-disable-next-line tempo/require-registered-list-scroll -- The Android sidebar has no native header to register with. */}
                  <AnimatedLegendList
                    ref={listRef}
                    onLayout={shelfAnchor.sync}
                    onLoad={handleListLoad}
                    onTouchStart={(event) => trackListTouches(event, true)}
                    onTouchEnd={(event) => trackListTouches(event, false)}
                    onTouchCancel={(event) => trackListTouches(event, false)}
                    itemLayoutAnimation={THREAD_LIST_ROW_LAYOUT}
                    data={listItems}
                    drawDistance={500}
                    estimatedItemSize={64}
                    maintainVisibleContentPosition={maintainVisibleContentPosition}
                    extraData={listExtraData}
                    getItemType={(item) =>
                      item.type === "list-thread" ? `list-thread:${item.item.variant}` : item.type
                    }
                    itemsAreEqual={sidebarItemsAreEqual}
                    keyExtractor={(item) => item.key}
                    renderItem={renderListItem}
                    contentContainerStyle={{
                      paddingBottom: androidListPaddingBottom,
                      paddingTop: 6,
                    }}
                    keyboardDismissMode="on-drag"
                    keyboardShouldPersistTaps="handled"
                    {...scrollGateHandlers}
                    recycleItems
                    scrollEventThrottle={16}
                    showsVerticalScrollIndicator={false}
                    style={styles.threadList}
                    ListEmptyComponent={listEmpty}
                  />
                </GestureDetector>
              </SwipeableScrollGateProvider>
            </HomeFirstPaintReadyContext>
          </ThreadPrDemandProvider>
        )}
        {recentSearchesOverlay}
      </View>
      {header}
      <ThreadUndoNotice
        visible={props.visible}
        onOpenThread={props.onOpenThread}
        onClearanceChange={setNoticeClearance}
        selectionBar={selectionBar}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  threadList: {
    flex: 1,
  },
  threadListContent: {
    paddingHorizontal: 8,
  },
});
