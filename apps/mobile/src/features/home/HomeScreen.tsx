import { WelcomeIntro } from "../../components/ui/WelcomeIntro";
import * as Atom from "effect/reactivity/Atom";
import {
  createListedThreadGroupsCache,
  createThreadGroupDestinationsCache,
} from "@drgloo/client-runtime/state/thread-groups";
import {
  THREAD_LIST_SETTLED_INITIAL_COUNT,
  THREAD_LIST_SETTLED_PAGE_COUNT,
  threadGroupHeadingPermissions,
  threadListRowsAreEqual,
} from "@drgloo/client-runtime/state/thread-list";
import { useGT, useMessages } from "gt-react-native";

import { useContentTopInset } from "../../components/ui/useBarInset";
import { usePaneRole } from "../../components/ui/Pane";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { RecentSearchList } from "./RecentSearchList";
import { useActiveNewTask } from "../../state/active-new-task";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import type { ThreadMoveDestination } from "../threads/threadOrder";
import type { LegendListRef, LegendListState } from "@legendapp/list/react-native";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { THREAD_LIST_ROW_LAYOUT } from "../threads/threadListAnimations";
import {
  type EnvironmentProject,
  type EnvironmentThreadShell,
} from "@drgloo/client-runtime/state/shell";
import { pickableProjectGroups } from "@drgloo/client-runtime/state/project-grouping";
import { threadSearchMatchKey } from "@drgloo/client-runtime/state/thread-search";
import type { ThreadSelectionState } from "@drgloo/client-runtime/state/thread-selection";
import type { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import type { ScopedProjectRef } from "@drgloo/contracts/environment";
import type { ThreadGroup } from "@drgloo/contracts/orchestrationV2";
import type { SidebarProjectGroupingMode } from "@drgloo/contracts/settings";
import { useAtomValue } from "@effect/atom-react";
import {
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import {
  Platform,
  ScrollView,
  useWindowDimensions,
  View,
  type ScrollViewProps,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { NativeScrollViewMarker as ScrollViewMarker } from "../../native/NativeScrollViewMarker";
import { GestureDetector, useNativeGesture } from "react-native-gesture-handler";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { cn } from "../../lib/cn";
import {
  ANDROID_READING_MAX_WIDTH,
  deriveCenteredContentHorizontalPadding,
} from "../../lib/layout";
import { useAdaptiveWorkspaceLayout } from "../layout/adaptive-workspace-context";
import { WallpaperBackdrop, useWallpaperSurfaceActive } from "../wallpaper/WallpaperBackdrop";
import { wallpaperSurfaceClassName } from "../wallpaper/wallpaperSurface";
import { EmptyState } from "../../components/ui/EmptyState";
import { FloatingActionButton } from "../../components/ui/FloatingActionButton";
import type { WorkspaceEnvironment, WorkspaceState } from "../../state/workspaceModel";
import { useSavedEnvironmentLabels } from "../../state/use-remote-environment-registry";
import { scopedProjectKey, scopedThreadKey } from "../../lib/scopedEntities";
import {
  NativePrimaryColumnContext,
  NativeWorkspaceTabActivityContext,
} from "../../native/v5-workspace-context";
import {
  useNativeColumnLayoutMetrics,
  useNativeLayoutMetrics,
} from "../../native/native-layout-metrics";
import { useWorkspaceListEmptyTopInset } from "../layout/workspace/workspace-list-insets";
import { useNativeWorkspaceColumnsSupported } from "../../native/NativeWorkspaceColumns";
import { requestThreadMessageJump } from "@drgloo/client-runtime/thread-message-jump";
import { useThreadListSearchMatches } from "../threads/useThreadListSearchMatches";
import {
  useThreadListProjectFolders,
  useThreadList,
  useThreadListSnoozePresets,
} from "../threads/useThreadList";
import { useSidebarRowThreadKey } from "../threads/useSidebarRowThreadKey";
import { useThreadListNow } from "../threads/use-thread-list-now";
import { useSearchScrollRestoration } from "../layout/workspace/useSearchScrollRestoration";
import { ThreadJumpHintBadge } from "../keyboard/ThreadJumpHintBadge";
import { useThreadJumpShortcuts } from "../keyboard/threadKeyboardShortcuts";
import { usePendingThreadOrder } from "../../state/thread-order";
import { threadListEnvironmentsAtom, threadListSnoozePresetsAtom } from "../../state/presentation";
import { threadRowPermissionsAtom } from "../../state/thread-row-permissions-atom";
import {
  DEFAULT_THREAD_ROW_PERMISSIONS,
  type ThreadRowPermissions,
} from "../../state/thread-row-permissions";
import type { PendingNewTask } from "../../state/use-pending-new-tasks";
import { useQueuedThreadKeys } from "../../state/use-thread-outbox";
import { showMoreOlderSettled } from "../../state/olderSettledShelf";
import { useThreadRowLayout, useThreadSwipes } from "../threads/thread-row-layout";
import {
  renderThreadListProjectFolderRow,
  ThreadListGroupHeader,
  ThreadListPendingRow,
  ThreadListRow,
  ThreadListSettledShelfHeader,
  ThreadListShowMoreRow,
  ThreadListSnoozedShelfHeader,
  ThreadListWorkingShelfHeader,
} from "../threads/thread-list-items";
import { useThreadRowProviderInstanceResolver } from "../threads/thread-provider-instance";
import { useOpenThreadPullRequests } from "../threads/use-open-thread-pull-requests";
import type { ThreadPrPresentation } from "../../state/thread-pr-presentation";
import { ThreadPrDemandProvider } from "../../state/thread-pr-demand";
import { isThreadListRowItem, type ThreadListRowItem } from "../threads/threadList";
import {
  insertThreadListShelfSpacer,
  ThreadListShelfSpacer,
  useThreadListShelfAnchor,
  type ThreadListShelfSpacerItem,
} from "../threads/thread-list-shelf-anchor";
import { useThreadListScrollAnchor } from "../threads/thread-list-scroll-anchor";
import { useThreadListShelfPreferences } from "../threads/use-thread-list-shelf-preferences";
import type { HomeListFilterMenuEnvironment } from "./home-list-filter-menu";
import {
  buildHomeProjectScopes,
  homeProjectDisplayNamesByKey,
  homeProjectIconFallbacksByKey,
  findHomeProjectScope,
  type HomeProjectScope,
  type HomeProjectSortOrder,
  sortHomeProjectScopes,
} from "./homeThreadList";
import { perfProbe } from "../development/perf-probe-hooks";
import {
  flushBootSnapshotSync,
  readBootSnapshotSync,
  updateBootSnapshot,
} from "../../persistence/boot-snapshot";
import { shellCachesReadAtom } from "../../state/shell";
import {
  applyBootFirstScreenShelfCounts,
  captureHomeFirstScreenSnapshot,
  homeFirstScreenFilterKey,
  homeFirstScreenSignature,
  type HydratedHomeBootFirstScreen,
} from "./home-boot-snapshot";
import {
  HomeFirstPaintReadyContext,
  markHomeFirstPaintReady,
  useHomeFirstPaintReady,
} from "./home-first-paint-gate";
import { createSwipeRowActivation } from "./swipe-row-activation";
import { SwipeableScrollGateProvider, useSwipeableScrollGate } from "./thread-swipe-actions";
import { FabTopContext, useFabScroll } from "./FabScrollContext";
import { useAndroidFloatingTabs } from "../settings/appearance/AppearancePreferencesProvider";
import {
  holdLaunchSplashForHomeRows,
  markLaunchSplashHomeBootSnapshotRowsRendered,
  settleLaunchSplashHomeRows,
  usePostSplashReady,
} from "./home-launch-splash";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../layout/workspace/WorkspaceTabsContext";
import { ThreadListFilters } from "./ThreadListFilters";
import { deriveHomeEmptyState } from "./home-empty-state";
import type { OpenThread } from "./HostPressurePill";
import { ThreadUndoNotice } from "./ThreadUndoNotice";
import {
  useThreadListSelection,
  type BulkThreadListHandlers,
} from "../threads/ThreadListSelectionBar";

interface HomeScreenProps {
  /** Whether this list is the one on screen; see `useHomeRouteVisible`. */
  readonly visible: boolean;
  readonly bootFirstScreen?: HydratedHomeBootFirstScreen | null;
  readonly selection: ThreadSelectionState;
  readonly onSelectionChange: (
    next: ThreadSelectionState | ((current: ThreadSelectionState) => ThreadSelectionState),
  ) => void;
  readonly onHasSelectableThreadsChange?: (hasSelectableThreads: boolean) => void;
  readonly bulkActions: BulkThreadListHandlers;
  readonly onOpenThread: OpenThread;
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly pendingTasks: ReadonlyArray<PendingNewTask>;
  readonly catalogState: WorkspaceState;
  readonly environments: ReadonlyArray<
    HomeListFilterMenuEnvironment & Pick<WorkspaceEnvironment, "connectionState">
  >;
  readonly searchActive?: boolean;
  readonly searchQuery: string;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly selectedProjectKey: string | null;
  readonly projectSortOrder: HomeProjectSortOrder;
  readonly projectGroupingMode: SidebarProjectGroupingMode;
  readonly projectScopes?: ReadonlyArray<HomeProjectScope>;
  readonly projectFilterOptions?: ReadonlyArray<{ readonly key: string; readonly label: string }>;
  readonly onSearchQueryChange: (query: string) => void;
  readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
  readonly onProjectChange: (projectKey: string | null) => void;
  readonly onAddConnection: () => void;
  readonly onOpenSettings: () => void;
  readonly onStartNewTask: () => void;
  readonly onSelectThread: (thread: EnvironmentThreadShell) => void;
  readonly onArchiveThread: (thread: EnvironmentThreadShell) => void;
  readonly onDeleteThread: (thread: EnvironmentThreadShell) => void;
  readonly onSettleThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onSnoozeThread: (
    thread: EnvironmentThreadShell,
    snoozedUntil: string,
  ) => Promise<boolean>;
  readonly onUnsnoozeThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onUnsettleThread: (thread: EnvironmentThreadShell) => void;
  readonly onPinThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onUnpinThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onSetThreadAutoSettle: (
    thread: EnvironmentThreadShell,
    enabled: boolean,
  ) => Promise<boolean>;
  readonly onMoveThread: (
    thread: EnvironmentThreadShell,
    direction: ThreadMoveDestination,
  ) => Promise<boolean>;
  readonly onRenameThread: (thread: EnvironmentThreadShell) => void;
  readonly onRegenerateThreadTitle: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onSelectPendingTask: (pendingTask: PendingNewTask) => void;
  readonly onDeletePendingTask: (pendingTask: PendingNewTask) => void;
  readonly onNewThreadOnBranch: (thread: EnvironmentThreadShell) => void;
  readonly onNewThreadInProject: (project: EnvironmentProject) => void;
  readonly onNewThreadInGroup: (group: ThreadGroup, projectRef: ScopedProjectRef) => void;
}

const ESTIMATED_THREAD_LIST_ROW_HEIGHT = 72;

type HomeListItem = ThreadListRowItem | ThreadListShelfSpacerItem;
// Rows away from the viewport skip their swipe actions (see
// swipe-row-activation), so render further ahead: a fast fling then reaches
// rows that are already built instead of rows still being rebuilt.
const THREAD_LIST_INITIAL_DRAW_DISTANCE = 150;
const THREAD_LIST_DRAW_DISTANCE = 1_000;
const FIRST_PAINT_SAFETY_TIMEOUT_MS = 2_000;
const LAYOUT_ANIMATIONS_IDLE_SETTLE_MS = 750;
const EMPTY_SNOOZE_PRESETS: ReadonlyMap<EnvironmentId, undefined> = new Map();
const EMPTY_THREAD_LIST_ITEMS: ReadonlyArray<ThreadListRowItem> = [];
const EMPTY_ROW_PERMISSIONS: ReadonlyMap<EnvironmentId, ThreadRowPermissions> = new Map();
const EMPTY_ROW_PERMISSIONS_ATOM = Atom.make<ReadonlyMap<EnvironmentId, ThreadRowPermissions>>(
  EMPTY_ROW_PERMISSIONS,
).pipe(Atom.keepAlive);

interface ListScrollTarget {
  readonly index: number;
  readonly viewOffset: number;
}

const ANDROID_LIST_TOP_SPACER_HEIGHT = 16;

/** The row at the top of the list and how far it sits from the viewport's top edge. */
function createListScrollAnchor() {
  let anchor: { readonly key: string; readonly viewOffset: number } | null = null;
  return {
    record: (state: LegendListState | undefined) => {
      const row = state?.data[state.start] as { readonly key: string } | undefined;
      if (!state || !row) return;
      // Row positions exclude the list header (the spacer below); the scroll offset includes it.
      const top = state.positionAtIndex(state.start) + ANDROID_LIST_TOP_SPACER_HEIGHT;
      anchor = { key: row.key, viewOffset: top - state.scroll };
    },
    resolve: (rows: ReadonlyArray<{ readonly key: string }>): ListScrollTarget | undefined => {
      if (!anchor) return undefined;
      const key = anchor.key;
      const index = rows.findIndex((row) => row.key === key);
      return index < 0 ? undefined : { index, viewOffset: anchor.viewOffset };
    },
  };
}

function HomeTopContentSpacer() {
  return <View style={{ height: ANDROID_LIST_TOP_SPACER_HEIGHT }} />;
}

function HomeScrollView(props: ComponentProps<typeof ScrollView>) {
  const primaryColumn = use(NativePrimaryColumnContext);
  const sidebarSurface = usePaneRole() === "sidebar" && primaryColumn !== null;
  const wallpaperActive = useWallpaperSurfaceActive();
  if (Platform.OS !== "ios") return <ScrollView {...props} />;

  // Register the scroll view explicitly; layout and header siblings hide it from UIKit.
  return (
    <ScrollViewMarker style={{ flex: 1 }}>
      <ScrollView
        {...props}
        // UIKit's scroll-edge material needs the scroll view's own surface color.
        className={cn(
          props.className,
          wallpaperActive ? undefined : sidebarSurface ? "bg-drawer" : "bg-screen",
        )}
      />
    </ScrollViewMarker>
  );
}

function renderHomeScrollView(props: ScrollViewProps) {
  // The list passes its content and ref in these props; keep the marker inside the real ScrollView.
  return <HomeScrollView {...props} />;
}

export function HomeScreen(props: HomeScreenProps) {
  const gt = useGT();
  const rowLayout = useThreadRowLayout();
  const threadSwipes = useThreadSwipes();
  const m = useMessages();
  const usesNativeWorkspaceColumns = useNativeWorkspaceColumnsSupported();
  const workspace = useWorkspaceTabControls();
  const threadsTab = useWorkspaceTabsSelector((state) => state.tabs.threads);
  const [initialScrollOffset] = useState(() => workspace?.getScrollOffset("threads") ?? 0);
  const [scrollAnchor] = useState(createListScrollAnchor);
  const primaryColumn = use(NativePrimaryColumnContext);
  const sidebarSurface = usePaneRole() === "sidebar" && primaryColumn !== null;
  const wallpaperActive = useWallpaperSurfaceActive();
  const sharedWallpaper = useAdaptiveWorkspaceLayout().layout.usesSplitView && wallpaperActive;
  const contentBackground =
    wallpaperSurfaceClassName(wallpaperActive, sidebarSurface ? "bg-drawer" : "bg-screen") ??
    undefined;
  const containerClassName = cn(
    "flex-1",
    wallpaperActive ? undefined : Platform.OS === "android" ? "bg-header" : contentBackground,
  );
  const columnMetrics = useNativeColumnLayoutMetrics();
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const activeNewTask = useActiveNewTask();
  const sidebarRowThreadKey = useSidebarRowThreadKey(primaryColumn?.selectedThreadKey ?? null);
  const selectedThreadKey = activeNewTask ? null : sidebarRowThreadKey;
  const fullSwipeWidth = primaryColumn && columnMetrics ? columnMetrics.width - 20 : undefined;
  const queuedThreadKeys = useQueuedThreadKeys();
  const openSwipeableRef = useRef<SwipeableMethods | null>(null);
  const homeScrollGesture = useNativeGesture();
  const insets = useSafeAreaInsets();
  const contentTopInset = useContentTopInset();
  const emptyTopInset = useWorkspaceListEmptyTopInset();
  const fabTop = use(FabTopContext);
  const floatingTabsEnabled = useAndroidFloatingTabs();
  const screenMetrics = useNativeLayoutMetrics();
  const contentSideInsets = usesNativeWorkspaceColumns
    ? (columnMetrics ?? screenMetrics)?.safeArea
    : undefined;
  // Wide Android lists need reading-width gutters to clear edges and camera cutouts.
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const firstPaintReady = useHomeFirstPaintReady();
  const androidListGutter =
    Platform.OS === "android"
      ? deriveCenteredContentHorizontalPadding({
          viewportWidth: windowWidth,
          maxContentWidth: ANDROID_READING_MAX_WIDTH,
          minimumPadding: 0,
        })
      : 0;
  const iosBottomClearance = Math.max(
    columnMetrics?.safeArea.bottom ?? insets.bottom,
    24,
    workspace?.bottomClearance ?? 0,
  );
  const searchEnvironmentIds =
    props.selectedEnvironmentId === null
      ? props.environments
          .filter((environment) => environment.connectionState === "connected")
          .map((environment) => environment.environmentId)
      : props.environments.some(
            (environment) =>
              environment.environmentId === props.selectedEnvironmentId &&
              environment.connectionState === "connected",
          )
        ? [props.selectedEnvironmentId]
        : [];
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

  const handleScrollBeginDrag = () => {
    openSwipeableRef.current?.close();
  };
  const openThreadPullRequests = useOpenThreadPullRequests();
  const handleOpenThreadPullRequests = (
    thread: EnvironmentThreadShell,
    pr: ThreadPrPresentation,
  ) => {
    openSwipeableRef.current?.close();
    openThreadPullRequests(thread, pr);
  };
  const onFabScroll = useFabScroll();
  const listRef = useRef<LegendListRef>(null);
  const searchMode = threadsTab?.searchMode;
  const restoredOffset = threadsTab?.scrollOffset;
  useSearchScrollRestoration(searchMode, () => {
    if (restoredOffset === undefined) return;
    void listRef.current?.scrollToOffset({
      offset: restoredOffset - contentTopInset,
      animated: false,
    });
  });
  const swipeRowActivation = createSwipeRowActivation();
  const activateVisibleRows = (rows: ReadonlyArray<HomeListItem>) => {
    const state = listRef.current?.getState();
    if (state === undefined || !(state.end >= 0)) return;
    swipeRowActivation.activate(
      rows.slice(Math.max(0, state.start - 2), state.end + 3).map((row) => row.key),
    );
  };
  // Status-bar, accessibility and programmatic scrolls bypass the gate; activate visible rows after settling.
  const activationTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- clears the row activation timer on unmount
  useEffect(() => () => clearTimeout(activationTimerRef.current), []);
  const hasSearchQuery = props.searchQuery.trim().length > 0;
  const handleListScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    onFabScroll?.(event);
    // A shrinking result list clamps the offset; keep the pre-search position for the list's remount.
    if (!hasSearchQuery) {
      workspace?.recordScrollOffset(
        "threads",
        Math.max(0, event.nativeEvent.contentOffset.y + contentTopInset),
      );
      if (Platform.OS === "android") scrollAnchor.record(listRef.current?.getState());
    }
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

  const {
    projects,
    selectedEnvironmentId,
    projectGroupingMode,
    projectScopes: providedProjectScopes,
    projectFilterOptions: providedProjectFilterOptions,
  } = props;
  const computedProjectScopes = useMemo(
    () =>
      providedProjectScopes !== undefined
        ? providedProjectScopes
        : buildHomeProjectScopes(
            {
              projects,
              environmentId: selectedEnvironmentId,
              projectGroupingMode,
            },
            m,
          ),
    [providedProjectScopes, projects, selectedEnvironmentId, projectGroupingMode, m],
  );
  const projectScopes = providedProjectScopes ?? computedProjectScopes;
  const projectIconFallbacksByKey = useMemo(
    () => homeProjectIconFallbacksByKey(projectScopes),
    [projectScopes],
  );
  const projectFilterOptions = useMemo(
    () =>
      providedProjectFilterOptions !== undefined
        ? providedProjectFilterOptions
        : pickableProjectGroups(
            firstPaintReady
              ? sortHomeProjectScopes({
                  scopes: projectScopes,
                  threads: props.threads,
                  pendingTasks: [],
                  projectSortOrder: "updated_at",
                })
              : projectScopes,
          ).map((scope) => ({
            key: scope.key,
            label: scope.title,
          })),
    [firstPaintReady, providedProjectFilterOptions, projectScopes, props.threads],
  );
  const projectByKey = useMemo(() => {
    const map = new Map<string, EnvironmentProject>();
    for (const project of projects) {
      map.set(scopedProjectKey(project.environmentId, project.id), project);
    }
    return map;
  }, [projects]);

  const projectScopeKey = props.selectedProjectKey;
  // An archived project's filter reads as all projects, matching the filter menu.
  const scopedProjectGroup = findHomeProjectScope(
    pickableProjectGroups(projectScopes),
    projectScopeKey,
  );
  const projectDisplayNameByKey = useMemo(
    () => homeProjectDisplayNamesByKey(projects, projectScopes),
    [projects, projectScopes],
  );
  const environmentLabelsById = useSavedEnvironmentLabels();
  const {
    search: threadSearch,
    searchMatches: threadSearchMatchByKey,
    projectTitleByKey: searchProjectTitleByKey,
    environmentLabelById: searchEnvironmentLabelById,
  } = useThreadListSearchMatches({
    threads: props.threads,
    projects: props.projects,
    projectDisplayNameByKey,
    environmentLabelsById,
    environmentIds: searchEnvironmentIds,
    projectRefs: scopedProjectGroup?.projectRefs ?? null,
    query: props.searchQuery,
    selectedThreadKey,
  });
  const handleSettleThread = props.onSettleThread;
  const handleSnoozeThread = props.onSnoozeThread;
  const handleUnsnoozeThread = props.onUnsnoozeThread;
  const handlePinThread = props.onPinThread;
  const handleMoveThread = props.onMoveThread;
  const handleUnpinThread = props.onUnpinThread;
  const handleSetThreadAutoSettle = props.onSetThreadAutoSettle;
  const handleRegenerateThreadTitle = props.onRegenerateThreadTitle;
  const handleRenameThread = props.onRenameThread;
  const handleDeleteThread = props.onDeleteThread;
  const handleUnsettleThread = props.onUnsettleThread;
  const [noticeClearance, setNoticeClearance] = useState(0);
  const [settledVisibleCount, setSettledVisibleCount] = useState(THREAD_LIST_SETTLED_INITIAL_COUNT);
  const settledResetKey = `${props.selectedEnvironmentId ?? "all"}:${projectScopeKey ?? "all"}:${props.searchQuery.trim()}`;
  const [lastSettledResetKey, setLastSettledResetKey] = useState(settledResetKey);
  if (lastSettledResetKey !== settledResetKey) {
    setLastSettledResetKey(settledResetKey);
    setSettledVisibleCount(THREAD_LIST_SETTLED_INITIAL_COUNT);
  }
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
  const listedThreadGroups = readListedThreadGroups(props.threads);
  const {
    projectFolders,
    scopeByKey: folderScopeByKey,
    toggleShowAll: toggleProjectFolderShowAll,
    resolveNewThreadProject,
  } = useThreadListProjectFolders({
    enabled: boringSidebarEnabled,
    projectScopes,
    threads: props.threads,
    filterScope: scopedProjectGroup,
    collapsedKeys: collapsedProjectFolderKeys,
    selectedThreadKey,
  });
  const now = useThreadListNow(props.threads);
  const shellCachesRead = useAtomValue(shellCachesReadAtom);
  const postSplashReady = usePostSplashReady();
  const listEnvironments = useAtomValue(threadListEnvironmentsAtom);
  const rowPermissionsByEnvironmentId = useAtomValue(
    firstPaintReady ? threadRowPermissionsAtom : EMPTY_ROW_PERMISSIONS_ATOM,
  );
  const {
    providersByEnvironmentId,
    machineByEnvironmentId,
    settlementEnvironmentIds,
    snoozeEnvironmentIds,
    pinningEnvironmentIds,
    autoSettleOptOutEnvironmentIds,
    pinReorderEnvironmentIds,
    activeReorderEnvironmentIds,
    titleRegenerationEnvironmentIds,
  } = listEnvironments;
  const effectiveSettlementEnvironmentIds =
    props.bootFirstScreen && settlementEnvironmentIds.size === 0
      ? props.bootFirstScreen.settlementEnvironmentIds
      : settlementEnvironmentIds;
  const snoozePresetsByEnvironmentId = useAtomValue(threadListSnoozePresetsAtom);
  const [readGroupDestinations] = useState(createThreadGroupDestinationsCache);
  const groupDestinationsOf = readGroupDestinations({
    threads: props.threads,
    projectLabel: (projectRef) => {
      const key = scopedProjectKey(projectRef.environmentId, projectRef.projectId);
      const project = projectByKey.get(key);
      return project &&
        project.archivedAt == null &&
        props.environments.some(
          (environment) =>
            environment.environmentId === projectRef.environmentId &&
            environment.connectionState === "connected",
        ) &&
        rowPermissionsByEnvironmentId.get(projectRef.environmentId)?.canGroupThreads === true
        ? (projectDisplayNameByKey.get(key) ?? project.title)
        : null;
    },
    environmentLabel: (environmentId) => environmentLabelsById.get(environmentId) ?? null,
  });
  const { minute: snoozePresetMinute, presetsByEnvironment: resolvedSnoozePresets } =
    useThreadListSnoozePresets(
      firstPaintReady ? snoozePresetsByEnvironmentId : EMPTY_SNOOZE_PRESETS,
      now,
    );
  const resolveProviderInstance = useThreadRowProviderInstanceResolver(providersByEnvironmentId);
  const pendingOrder = usePendingThreadOrder();
  const {
    layout: threadListLayout,
    items: rawThreadListItems,
    contentOnlyThreadKeys,
    olderSettledShelf,
    olderSettledFailed,
  } = useThreadList({
    threads: props.threads,
    pendingTasks: props.pendingTasks,
    environmentId: props.selectedEnvironmentId,
    projectRefs: scopedProjectGroup === null ? null : scopedProjectGroup.projectRefs,
    searchQuery: props.searchQuery,
    searchMatches: threadSearchMatchByKey,
    projectTitleByKey: searchProjectTitleByKey,
    ...(searchEnvironmentLabelById === undefined
      ? {}
      : { environmentLabelById: searchEnvironmentLabelById }),
    settlementEnvironmentIds: effectiveSettlementEnvironmentIds,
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
    deferSecondaryWork: !firstPaintReady,
    projectFolders,
    toggledGroupKeys,
  });
  const bootFirstScreenShelfCounts = props.bootFirstScreen?.shelfCounts;
  const threadListItems = useMemo(
    () =>
      bootFirstScreenShelfCounts
        ? applyBootFirstScreenShelfCounts(rawThreadListItems, bootFirstScreenShelfCounts, {
            workingShelfEnabled,
            workingShelfExpanded,
            snoozedShelfExpanded,
            settledShelfExpanded,
          })
        : rawThreadListItems,
    [
      bootFirstScreenShelfCounts,
      rawThreadListItems,
      settledShelfExpanded,
      snoozedShelfExpanded,
      workingShelfEnabled,
      workingShelfExpanded,
    ],
  );
  // Called as `props.onSelectThread(...)`, the compiler would cache this handler on the whole
  // props object, which is new on every render of Home's parent.
  const { onSelectThread, onNewThreadInProject } = props;
  // A row listed for a message match opens the thread at that message, by
  // tap or by shortcut.
  const selectThread = (thread: EnvironmentThreadShell) => {
    const key = threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id });
    const messageId = contentOnlyThreadKeys.has(key)
      ? threadSearchMatchByKey.get(key)?.messageId
      : undefined;
    if (messageId) {
      requestThreadMessageJump(scopedThreadKey(thread.environmentId, thread.id), messageId);
    }
    onSelectThread(thread);
  };
  const visibleThreads = threadListItems.flatMap((item) =>
    item.type === "list-thread" ? [item.item.thread] : [],
  );
  const hasVisibleThreads = visibleThreads.length > 0;
  const { onHasSelectableThreadsChange } = props;
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- mirrors filtered visible thread availability up to HomeRouteScreen's Android header filter menu
  useEffect(() => {
    onHasSelectableThreadsChange?.(hasVisibleThreads);
  }, [hasVisibleThreads, onHasSelectableThreadsChange]);
  const { selectionMode, selectedThreadKeys, startSelection, toggleSelection, selectionBar } =
    useThreadListSelection({
      selection: props.selection,
      onSelectionChange: props.onSelectionChange,
      visibleThreads,
      active: props.visible,
      now,
      listEnvironments,
      rowPermissionsByEnvironmentId,
      resolvedSnoozePresets,
      queuedThreadKeys,
      actions: props.bulkActions,
      onBeforeEnterSelection: () => openSwipeableRef.current?.close(),
    });
  const homeListItems = useMemo(
    () => insertThreadListShelfSpacer(threadListItems),
    [threadListItems],
  );
  const hasAnyThreads =
    threadListItems.length > 0 ||
    props.threads.some((thread) => thread.archivedAt === null) ||
    props.pendingTasks.length > 0 ||
    threadListLayout.settledCount > 0 ||
    (boringSidebarEnabled &&
      (props.projects.some((project) => project.pinnedAt != null && project.archivedAt == null) ||
        scopedProjectGroup !== null ||
        (threadListLayout.projectFolders?.length ?? 0) > 0));
  const listPaddingBottom = Math.max(
    noticeClearance,
    Platform.OS === "ios"
      ? iosBottomClearance
      : floatingTabsEnabled && workspace
        ? workspace.bottomClearance
        : Math.max(insets.bottom, 16, (fabTop ?? 0) + 12),
  );
  const listMounted = hasAnyThreads && (Platform.OS !== "android" || threadListItems.length > 0);
  // Android unmounts the list for an empty search. A remount measures rows afresh, so a pixel
  // offset drifts; anchor on the row that was at the top when returning to the unfiltered list.
  const [lastListMounted, setLastListMounted] = useState(listMounted);
  const [remountScrollIndex, setRemountScrollIndex] = useState<ListScrollTarget | undefined>();
  if (lastListMounted !== listMounted) {
    setLastListMounted(listMounted);
    setRemountScrollIndex(
      listMounted && Platform.OS === "android" && !hasSearchQuery
        ? scrollAnchor.resolve(homeListItems)
        : undefined,
    );
  }
  const shelfAnchor = useThreadListShelfAnchor({
    listRef,
    listMounted,
    estimatedItemSize: ESTIMATED_THREAD_LIST_ROW_HEIGHT,
    nativeTopInset: Platform.OS === "ios" ? contentTopInset : 0,
    paddingBottom: listPaddingBottom,
    hasShelves: homeListItems !== threadListItems,
  });
  const { bindContainer, maintainVisibleContentPosition } = useThreadListScrollAnchor(
    homeListItems,
    props.visible &&
      !hasSearchQuery &&
      (searchMode === undefined || searchMode === "resting") &&
      pendingOrder === null &&
      activeNewTask === null &&
      shelfPreferencesLoaded,
    props.selectedEnvironmentId,
    scopedProjectGroup?.key ?? null,
    () => listRef.current?.getState(),
  );
  const jumpHintByKey = useThreadJumpShortcuts(
    firstPaintReady ? threadListItems : EMPTY_THREAD_LIST_ITEMS,
    props.visible && tabActive,
    selectThread,
    props.onSelectPendingTask,
  );
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- reads the list's visible range after commit to enable swipe gestures on those rows
  useEffect(() => {
    if (firstPaintReady && swipeEnabled) activateVisibleRows(homeListItems);
  }, [activateVisibleRows, firstPaintReady, homeListItems, swipeEnabled]);

  const effectiveRowPermissionsByEnvironmentId = firstPaintReady
    ? rowPermissionsByEnvironmentId
    : EMPTY_ROW_PERMISSIONS;

  const homeItemsAreEqual = (previous: HomeListItem, item: HomeListItem): boolean => {
    if (previous.type === "list-shelf-spacer" && item.type === "list-shelf-spacer") {
      return true;
    }
    if (isThreadListRowItem(previous) && isThreadListRowItem(item)) {
      return threadListRowsAreEqual(previous, item);
    }
    return false;
  };

  const renderItem = ({ item }: { readonly item: HomeListItem }) => {
    // Pending rows place their own hint, below the section divider they may start with.
    const jumpHint = item.type === "list-pending" ? undefined : jumpHintByKey?.get(item.key);
    // Always a fragment, so the hint coming and going never remounts the row under it.
    return (
      <>
        {renderRow(item)}
        {jumpHint ? <ThreadJumpHintBadge label={jumpHint} /> : null}
      </>
    );
  };
  const renderRow = (item: HomeListItem) => {
    if (item.type === "list-shelf-spacer") {
      return <ThreadListShelfSpacer store={shelfAnchor.store} />;
    }
    if (item.type === "list-pending") {
      const pendingScopeKey = scopedProjectKey(
        item.pendingTask.environmentId,
        item.pendingTask.projectId,
      );
      return (
        <ThreadListPendingRow
          pane={sidebarSurface ? "sidebar" : "screen"}
          pendingTask={item.pendingTask}
          rowLayout={rowLayout}
          selected={
            activeNewTask?.pendingKey === item.pendingTask.key ||
            (item.pendingTask.kind === "pending" &&
              scopedThreadKey(item.pendingTask.environmentId, item.pendingTask.message.threadId) ===
                selectedThreadKey)
          }
          project={projectByKey.get(pendingScopeKey) ?? null}
          projectDisplayName={projectDisplayNameByKey.get(pendingScopeKey) ?? null}
          projectIconFallbacks={projectIconFallbacksByKey.get(pendingScopeKey)}
          environmentLabel={
            environmentLabelsById.size > 1
              ? (environmentLabelsById.get(item.pendingTask.environmentId) ?? null)
              : null
          }
          environmentMachine={machineByEnvironmentId.get(item.pendingTask.environmentId)}
          showPendingDivider={item.showPendingDivider}
          jumpHint={jumpHintByKey?.get(item.key)}
          showTrailingDivider={item.showTrailingDivider}
          onSelectPendingTask={props.onSelectPendingTask}
          onDeletePendingTask={props.onDeletePendingTask}
          fullSwipeWidth={fullSwipeWidth}
          onSwipeableClose={handleSwipeableClose}
          onSwipeableWillOpen={handleSwipeableWillOpen}
          simultaneousSwipeGesture={homeScrollGesture}
          activationKey={item.key}
        />
      );
    }
    if (item.type === "list-group") {
      return (
        <ThreadListGroupHeader
          heading={item.heading}
          sharedWakeLabelText={item.sharedWakeLabelText}
          {...threadGroupHeadingPermissions({
            heading: item.heading,
            canOperate: (id) => rowPermissionsByEnvironmentId.get(id)?.canOperateThread === true,
            canTriage: (id) => {
              const permissions = rowPermissionsByEnvironmentId.get(id);
              return permissions?.canOperateThread === true || permissions?.triageOnly === true;
            },
            pinningEnvironmentIds,
            settlementEnvironmentIds,
            snoozeEnvironmentIds,
          })}
          snoozePresets={resolvedSnoozePresets.get(item.heading.environmentIds[0]!)}
          snoozePresetSettings={snoozePresetsByEnvironmentId.get(item.heading.environmentIds[0]!)}
          actions={props.bulkActions}
          newThreadDestinations={groupDestinationsOf(item.heading.group.id)}
          onNewThreadInGroup={props.onNewThreadInGroup}
          onToggle={toggleThreadGroup}
          pane={sidebarSurface ? "sidebar" : "screen"}
        />
      );
    }
    if (item.type === "list-project-folder" || item.type === "list-project-folder-more") {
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
        pane: sidebarSurface ? "sidebar" : "screen",
      });
    }
    if (item.type === "list-working-shelf") {
      return (
        <ThreadListWorkingShelfHeader
          count={item.count}
          disabled={item.disabled}
          expanded={item.expanded}
          onToggle={toggleWorkingShelf}
          pane={sidebarSurface ? "sidebar" : "screen"}
        />
      );
    }
    if (item.type === "list-snoozed-shelf") {
      return (
        <ThreadListSnoozedShelfHeader
          count={item.count}
          disabled={item.disabled}
          expanded={item.expanded}
          onToggle={toggleSnoozedShelf}
          pane={sidebarSurface ? "sidebar" : "screen"}
        />
      );
    }
    if (item.type === "list-settled-shelf") {
      return (
        <ThreadListSettledShelfHeader
          count={item.count}
          disabled={item.disabled}
          expanded={item.expanded}
          onToggle={toggleSettledShelf}
          pane={sidebarSurface ? "sidebar" : "screen"}
        />
      );
    }
    const thread = item.item.thread;
    const threadKey = scopedThreadKey(thread.environmentId, thread.id);
    const searchMatchKey = threadSearchMatchKey({
      environmentId: thread.environmentId,
      threadId: thread.id,
    });
    // Only rows listed for their messages show one and open at it.
    const searchMatch = contentOnlyThreadKeys.has(searchMatchKey)
      ? threadSearchMatchByKey.get(searchMatchKey)
      : undefined;
    const rowPermissions =
      effectiveRowPermissionsByEnvironmentId.get(thread.environmentId) ??
      DEFAULT_THREAD_ROW_PERMISSIONS;
    return (
      <ThreadListRow
        threadSwipes={threadSwipes}
        rowLayout={rowLayout}
        pane={sidebarSurface ? "sidebar" : "screen"}
        selected={threadKey === selectedThreadKey}
        selectionMode={selectionMode}
        multiSelected={selectedThreadKeys.has(threadKey)}
        onStartMultiSelect={startSelection}
        onToggleMultiSelect={toggleSelection}
        fullSwipeWidth={fullSwipeWidth}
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
        snoozePresetMinute={snoozePresetMinute}
        resolvedSnoozePresets={resolvedSnoozePresets.get(thread.environmentId)}
        snoozeWakeLabelText={item.snoozeWakeLabelText}
        timeLabel={item.timeLabel}
        showTrailingDivider={item.showTrailingDivider}
        project={projectByKey.get(scopedProjectKey(thread.environmentId, thread.projectId)) ?? null}
        projectDisplayName={
          projectDisplayNameByKey.get(scopedProjectKey(thread.environmentId, thread.projectId)) ??
          null
        }
        projectIconFallbacks={projectIconFallbacksByKey.get(
          scopedProjectKey(thread.environmentId, thread.projectId),
        )}
        providerInstance={resolveProviderInstance(thread)}
        providers={providersByEnvironmentId.get(thread.environmentId)}
        environmentLabel={
          environmentLabelsById.size > 1
            ? (environmentLabelsById.get(thread.environmentId) ?? null)
            : null
        }
        environmentMachine={machineByEnvironmentId.get(thread.environmentId)}
        searchMatch={searchMatch}
        // Only rows that show the query get it, so a new one does not render the others.
        searchQuery={searchMatch ? threadSearch.query : ""}
        onSelectThread={selectThread}
        onOpenThreadPullRequests={handleOpenThreadPullRequests}
        onDeleteThread={handleDeleteThread}
        onArchiveThread={props.onArchiveThread}
        onRenameThread={handleRenameThread}
        onRegenerateThreadTitle={handleRegenerateThreadTitle}
        titleRegenerationSupported={titleRegenerationEnvironmentIds.has(thread.environmentId)}
        canOperateThread={rowPermissions.canOperateThread}
        triageOnly={rowPermissions.triageOnly}
        canShareWithGuest={rowPermissions.canShareWithGuest}
        canMoveThreads={rowPermissions.canMoveThreads}
        settlementSupported={snoozePresetsByEnvironmentId.has(thread.environmentId)}
        onSettleThread={handleSettleThread}
        snoozeSupported={snoozePresetsByEnvironmentId.has(thread.environmentId)}
        snoozePresets={snoozePresetsByEnvironmentId.get(thread.environmentId)}
        pinningSupported={pinningEnvironmentIds.has(thread.environmentId)}
        autoSettleOptOutSupported={autoSettleOptOutEnvironmentIds.has(thread.environmentId)}
        reorderSupported={item.reorderSupported}
        canMoveUp={item.canMoveUp}
        canMoveDown={item.canMoveDown}
        onSnoozeThread={handleSnoozeThread}
        onUnsnoozeThread={handleUnsnoozeThread}
        onUnsettleThread={handleUnsettleThread}
        onPinThread={handlePinThread}
        onUnpinThread={handleUnpinThread}
        onSetThreadAutoSettle={handleSetThreadAutoSettle}
        onMoveThread={handleMoveThread}
        onSwipeableClose={handleSwipeableClose}
        onSwipeableWillOpen={handleSwipeableWillOpen}
        simultaneousSwipeGesture={homeScrollGesture}
        activationKey={item.key}
      />
    );
  };
  const keyExtractor = (item: HomeListItem) => item.key;

  // extraData changes invalidate every visible row; keep reorder support on items and the snooze minute in rows to limit updates.
  const extraData = {
    jumpHintByKey,
    listedThreadGroups,
    activeNewTask,
    projectByKey,
    projectIconFallbacksByKey,
    projectDisplayNameByKey,
    providersByEnvironmentId,
    machineByEnvironmentId,
    settlementEnvironmentIds,
    snoozeEnvironmentIds,
    pinningEnvironmentIds,
    autoSettleOptOutEnvironmentIds,
    titleRegenerationEnvironmentIds,
    snoozePresetsByEnvironmentId,
    rowPermissionsByEnvironmentId: effectiveRowPermissionsByEnvironmentId,
    environmentLabelsById,
    searchQuery: props.searchQuery,
    selectedThreadKey,
    selectionMode,
    selectedThreadKeys,
    folderScopeByKey,
    threadSearchMatchByKey,
    rowLayout,
    threadSwipes,
  };

  // A hidden list gets no layout, so it never reports its rows as laid out.
  const hasRowsToLayOut = props.visible && hasAnyThreads && threadListItems.length > 0;
  // Until the sidebar column measures itself, Home lays out with the screen's insets (the unfolded
  // Duo's bar edge), then jumps. The column reports presented only after that, so check the tab.
  const awaitsColumnInsets =
    sidebarSurface && tabActive && usesNativeWorkspaceColumns && columnMetrics === null;
  const holdsLaunchSplash = hasRowsToLayOut || awaitsColumnInsets;
  const usingBootFirstScreen = props.bootFirstScreen != null;
  const rowsCommittedMarkedRef = useRef(false);
  const rowsLoadedMarkedRef = useRef(false);
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- holds the native launch splash, which is outside React, until the rows are gone or this list unmounts; a layout effect runs before the splash hides in this commit
  useLayoutEffect(() => {
    if (!holdsLaunchSplash) return undefined;
    if (hasRowsToLayOut && !rowsCommittedMarkedRef.current) {
      rowsCommittedMarkedRef.current = true;
      perfProbe?.mark("home-rows-committed");
    }
    if (hasRowsToLayOut && usingBootFirstScreen) {
      markLaunchSplashHomeBootSnapshotRowsRendered();
    }
    return holdLaunchSplashForHomeRows();
  }, [hasRowsToLayOut, holdsLaunchSplash, usingBootFirstScreen]);
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- guarantees the post-first-paint gate opens even when the settled list is genuinely empty or onLoad does not fire
  useEffect(() => {
    if (firstPaintReady) return;
    if (!hasRowsToLayOut && shellCachesRead) {
      markHomeFirstPaintReady();
      return;
    }
    const timer = setTimeout(markHomeFirstPaintReady, FIRST_PAINT_SAFETY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [firstPaintReady, hasRowsToLayOut, shellCachesRead]);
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
  const lastPersistedSnapshotSigRef = useRef<string | null>(null);
  const activeFilterKey = homeFirstScreenFilterKey(
    props.selectedEnvironmentId,
    props.selectedProjectKey,
  );
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- persists the top-20 Home rows into the synchronous SQLite boot snapshot once first paint and shell caches settle
  useEffect(() => {
    if (!firstPaintReady || !shellCachesRead || usingBootFirstScreen || hasSearchQuery) return;
    // Never clobber persisted rows with an empty snapshot while hidden or while any configured
    // environment is still connecting/loading its initial shell snapshot.
    if (
      threadListItems.length === 0 &&
      (!props.visible ||
        props.catalogState.isLoadingConnections ||
        props.catalogState.hasPendingShellSnapshot ||
        props.catalogState.hasSyncingConnectedEnvironment ||
        (props.catalogState.hasConnections && !props.catalogState.hasLoadedShellSnapshot))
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
    firstPaintReady,
    hasSearchQuery,
    projectByKey,
    props.catalogState.hasConnections,
    props.catalogState.hasLoadedShellSnapshot,
    props.catalogState.hasPendingShellSnapshot,
    props.catalogState.hasSyncingConnectedEnvironment,
    props.catalogState.isLoadingConnections,
    props.visible,
    settlementEnvironmentIds,
    shellCachesRead,
    threadListItems,
    threadListLayout,
    usingBootFirstScreen,
  ]);
  const selectedEnvironmentLabel =
    props.selectedEnvironmentId === null
      ? null
      : (environmentLabelsById.get(props.selectedEnvironmentId) ?? "this environment");
  const emptyState = deriveHomeEmptyState(props.catalogState, props.projects.length, m);
  const bottomNotice = (
    <ThreadUndoNotice
      visible={props.visible}
      onOpenThread={props.onOpenThread}
      onClearanceChange={setNoticeClearance}
      selectionBar={selectionBar}
    />
  );

  const recentSearchesOverlay = (
    <RecentSearchList
      active={Boolean(props.searchActive) && !hasSearchQuery}
      onSelect={props.onSearchQueryChange}
      surface={sidebarSurface ? "drawer" : "screen"}
      contentInsetAdjustmentBehavior="never"
      contentInset={Platform.OS === "ios" ? { top: contentTopInset } : undefined}
      contentContainerStyle={{
        paddingTop: 8,
        paddingBottom: listPaddingBottom,
        paddingLeft: contentSideInsets?.left ?? 0,
        paddingRight: contentSideInsets?.right ?? 0,
      }}
    />
  );

  if (!hasAnyThreads) {
    return (
      <View className={containerClassName}>
        {wallpaperActive && !sharedWallpaper ? <WallpaperBackdrop /> : null}
        <ScreenContent surface={sidebarSurface ? "drawer" : "screen"}>
          <View className="flex-1">
            <View
              className={cn(
                "flex-1 items-center justify-center px-8",
                Platform.OS !== "android" && contentBackground,
              )}
              style={{
                paddingBottom:
                  Platform.OS === "ios" ? iosBottomClearance : Math.max(insets.bottom, 24),
                paddingTop: emptyTopInset,
                paddingLeft: 32 + (contentSideInsets?.left ?? 0),
                paddingRight: 32 + (contentSideInsets?.right ?? 0),
              }}
            >
              {emptyState.showsAddEnvironment && !emptyState.loading && !sidebarSurface ? (
                <WelcomeIntro>
                  <EmptyState
                    title={emptyState.title}
                    detail={emptyState.detail}
                    actionLabel={gt("Add environment")}
                    onAction={props.onAddConnection}
                    variant="plain"
                  />
                </WelcomeIntro>
              ) : (
                <View className="w-full max-w-[430px]">
                  <EmptyState
                    title={emptyState.title}
                    detail={emptyState.detail}
                    actionLabel={emptyState.showsAddEnvironment ? gt("Add environment") : undefined}
                    onAction={emptyState.showsAddEnvironment ? props.onAddConnection : undefined}
                    action={
                      Platform.OS === "android" && emptyState.showsAddEnvironment ? (
                        <FloatingActionButton
                          label={gt("Add environment")}
                          icon="plus"
                          variant="extended"
                          tone="primary"
                          onPress={props.onAddConnection}
                        />
                      ) : undefined
                    }
                    variant="plain"
                  />
                  {emptyState.loading ? (
                    <View className="mt-4 items-center">
                      <AppActivityIndicator colorClassName="accent-icon-muted" />
                    </View>
                  ) : null}
                </View>
              )}
            </View>
            {recentSearchesOverlay}
          </View>
        </ScreenContent>
        {bottomNotice}
      </View>
    );
  }

  const topSpacer = Platform.OS === "ios" ? undefined : <HomeTopContentSpacer />;

  const listHeader = (
    <>
      {topSpacer}
      {Platform.OS === "ios" && workspace ? (
        <ThreadListFilters
          gutter={sidebarSurface ? 8 : 0}
          environments={props.environments}
          projects={projectFilterOptions}
          selectedEnvironmentId={props.selectedEnvironmentId}
          selectedProjectKey={props.selectedProjectKey}
          onEnvironmentChange={props.onEnvironmentChange}
          onProjectChange={props.onProjectChange}
        />
      ) : null}
    </>
  );

  const listEmpty =
    hasSearchQuery && threadSearch.isPending ? (
      <EmptyState
        title={gt("Searching thread messages…")}
        detail={gt('Looking for "{query}" in messages.', { query: props.searchQuery })}
        variant={Platform.OS === "android" ? "plain" : undefined}
      />
    ) : hasSearchQuery && threadSearch.failed ? (
      <EmptyState
        title={gt("Search failed")}
        detail={gt('Couldn\'t search messages for "{query}". Change the search to try again.', {
          query: props.searchQuery,
        })}
        variant={Platform.OS === "android" ? "plain" : undefined}
      />
    ) : hasSearchQuery ? (
      <EmptyState
        title={gt("No results")}
        detail={gt('No threads matching "{query}".', { query: props.searchQuery })}
        variant={Platform.OS === "android" ? "plain" : undefined}
      />
    ) : scopedProjectGroup !== null ? (
      <EmptyState
        title={gt("No threads in {name}", { name: scopedProjectGroup.title })}
        detail={gt("Choose another project or create a new task.")}
        variant={Platform.OS === "android" ? "plain" : undefined}
      />
    ) : selectedEnvironmentLabel ? (
      <EmptyState
        title={gt("No threads in {name}", { name: selectedEnvironmentLabel })}
        detail={gt("Choose another environment or create a new task.")}
        variant={Platform.OS === "android" ? "plain" : undefined}
      />
    ) : (
      <EmptyState
        title={gt("No threads yet")}
        detail={gt("Create a task to start a new coding session.")}
        variant={Platform.OS === "android" ? "plain" : undefined}
      />
    );

  if (Platform.OS === "android" && threadListItems.length === 0) {
    return (
      <View className="flex-1">
        {wallpaperActive && !sharedWallpaper ? <WallpaperBackdrop /> : null}
        <ScreenContent surface="screen">
          <View className="flex-1">
            <View
              className="flex-1 items-center justify-center px-4"
              style={{ paddingBottom: insets.bottom }}
            >
              {listEmpty}
            </View>
            {recentSearchesOverlay}
          </View>
        </ScreenContent>
        {bottomNotice}
      </View>
    );
  }

  const estimatedListWidth = Math.round(
    columnMetrics?.width ??
      (sidebarSurface ? Math.min(380, Math.round(windowWidth * 0.32)) : windowWidth),
  );
  const estimatedListHeight = Math.round(columnMetrics?.height ?? windowHeight);

  return (
    <View className={containerClassName}>
      {wallpaperActive && !sharedWallpaper ? <WallpaperBackdrop /> : null}
      <ScreenContent surface="screen">
        <View
          ref={bindContainer}
          className={cn("flex-1", Platform.OS !== "android" && contentBackground)}
        >
          <ThreadPrDemandProvider visible={props.visible && firstPaintReady}>
            <HomeFirstPaintReadyContext value={firstPaintReady}>
              <SwipeableScrollGateProvider enabled={swipeEnabled} activation={swipeRowActivation}>
                <GestureDetector gesture={homeScrollGesture}>
                  <AnimatedLegendList
                    itemLayoutAnimation={
                      layoutAnimationsEnabled ? THREAD_LIST_ROW_LAYOUT : undefined
                    }
                    ref={listRef}
                    onLayout={shelfAnchor.sync}
                    onLoad={() => {
                      if (!rowsLoadedMarkedRef.current) {
                        rowsLoadedMarkedRef.current = true;
                        perfProbe?.mark("home-rows-loaded");
                      }
                      settleLaunchSplashHomeRows();
                      shelfAnchor.sync();
                      if (firstPaintReady) activateVisibleRows(homeListItems);
                    }}
                    onTouchStart={(event) => {
                      threadSearch.holdOrder?.();
                      trackListTouches(event, true);
                    }}
                    onTouchEnd={(event) => trackListTouches(event, false)}
                    onTouchCancel={(event) => trackListTouches(event, false)}
                    renderScrollComponent={Platform.OS === "ios" ? renderHomeScrollView : undefined}
                    data={homeListItems}
                    renderItem={renderItem}
                    keyExtractor={keyExtractor}
                    getItemType={(item) =>
                      item.type === "list-thread" ? `list-thread:${item.item.variant}` : item.type
                    }
                    itemsAreEqual={homeItemsAreEqual}
                    estimatedItemSize={ESTIMATED_THREAD_LIST_ROW_HEIGHT}
                    {...(estimatedListWidth > 0 && estimatedListHeight > 0
                      ? {
                          estimatedListSize: {
                            width: estimatedListWidth,
                            height: estimatedListHeight,
                          },
                        }
                      : {})}
                    drawDistance={
                      firstPaintReady
                        ? THREAD_LIST_DRAW_DISTANCE
                        : THREAD_LIST_INITIAL_DRAW_DISTANCE
                    }
                    showImmediately
                    maintainVisibleContentPosition={maintainVisibleContentPosition}
                    recycleItems
                    extraData={extraData}
                    ListHeaderComponent={listHeader}
                    // Lifted above the rows so an iOS filter menu's dismissal morph is not covered.
                    ListHeaderComponentStyle={{ zIndex: 1 }}
                    ListFooterComponent={
                      settledShelfExpanded && threadListLayout.hiddenSettledCount > 0 ? (
                        <ThreadListShowMoreRow
                          pane={sidebarSurface ? "sidebar" : "screen"}
                          hiddenCount={threadListLayout.hiddenSettledCount}
                          {...(olderSettledShelf.loading
                            ? { state: "loading" as const }
                            : olderSettledFailed
                              ? { state: "failed" as const }
                              : {})}
                          onPress={() =>
                            showMoreOlderSettled(
                              olderSettledShelf,
                              olderSettledFailed,
                              showMoreSettled,
                            )
                          }
                        />
                      ) : null
                    }
                    // Rows inset their own content, so the card needs the same inset to clear the edges.
                    ListEmptyComponent={
                      <View className={sidebarSurface ? "px-3" : "px-5"}>{listEmpty}</View>
                    }
                    style={{ flex: 1 }}
                    automaticallyAdjustsScrollIndicatorInsets={Platform.OS === "ios"}
                    contentInsetAdjustmentBehavior="never"
                    contentInset={Platform.OS === "ios" ? { top: contentTopInset } : undefined}
                    initialScrollIndex={remountScrollIndex}
                    initialScrollOffset={
                      remountScrollIndex === undefined && initialScrollOffset > 0
                        ? initialScrollOffset - contentTopInset
                        : undefined
                    }
                    showsVerticalScrollIndicator={false}
                    keyboardDismissMode="on-drag"
                    keyboardShouldPersistTaps="handled"
                    {...scrollGateHandlers}
                    scrollEventThrottle={16}
                    contentContainerStyle={{
                      paddingLeft:
                        (contentSideInsets?.left ?? 0) +
                        (sidebarSurface ? 8 : 0) +
                        androidListGutter,
                      paddingRight:
                        (contentSideInsets?.right ?? 0) +
                        (sidebarSurface ? 8 : 0) +
                        androidListGutter,
                      paddingBottom: listPaddingBottom,
                    }}
                  />
                </GestureDetector>
              </SwipeableScrollGateProvider>
            </HomeFirstPaintReadyContext>
          </ThreadPrDemandProvider>
          {recentSearchesOverlay}
        </View>
      </ScreenContent>
      {bottomNotice}
    </View>
  );
}
