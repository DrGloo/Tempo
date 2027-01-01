import type { NavigationState } from "@react-navigation/native";
import type { EnvironmentId, ThreadId } from "@drgloo/contracts/baseSchemas";
import { requireOptionalNativeModule } from "expo";
import * as Linking from "expo-linking";
import { AppState, Dimensions, Platform } from "react-native";

import { environmentCatalog } from "../../../connection/catalog";
import { refreshActiveLaunchHint } from "../../../connection/launch-hint";
import { shouldHandleAppLink } from "../../../lib/appLinking";
import { deriveLayout, windowHasColumnsBeforeMetrics } from "../../../lib/layout";
import { rootStackState, type RootStackNavigation } from "../../../lib/root-stack-reset";
import {
  NATIVE_METRICS_TIMEOUT_MS,
  nativeWorkspaceColumnsSupportedFor,
} from "../../../native/NativeWorkspaceColumns";
import {
  currentNativeLayoutMetrics,
  firstNativeLayoutMetrics,
} from "../../../native/native-layout-metrics";
import {
  flushBootSnapshotSync,
  readBootSnapshotSync,
  updateBootSnapshot,
} from "../../../persistence/boot-snapshot";
import {
  loadPreferences,
  registerWorkspaceSelectionEnvironmentClearedListener,
  savePreferencesPatch,
} from "../../../persistence/imperative";

import { workspaceRoutesOf } from "../workspace-overlay-routes";
import type { ThreadWorkGroupScrollPosition } from "../../threads/thread-feed-scroll-position";
import type { WorkspaceSelections } from "../../../persistence/mobile-preferences";
import { appAtomRegistry } from "../../../state/atom-registry";
import { resolveComposerDraftEnvironment } from "../../../state/new-task-draft-key";
import { environmentPresentations } from "../../../state/presentation";
import { environmentThreadShells, startOpeningEnvironmentThread } from "../../../state/threads";
import { environmentShell } from "../../../state/shell";
import {
  newTaskFlowKey,
  readNewTaskFlowState,
  registerNewTaskFlowUpdatedListener,
} from "../../threads/new-task-flow-state";

import {
  rememberedSettingsPage,
  threadHasPageOpened,
  workspaceSelectionsIn,
  type WorkspaceSelectionCheck,
} from "./workspace-tab-navigation";

// Only iOS columns reopen a remembered page; Android always opens a tab on its list.
const REMEMBERS = Platform.OS === "ios";

// Read synchronously when a tab opens, so it lives in memory and is saved when the app leaves
// the foreground rather than on every chat switch.
let selections: WorkspaceSelections = {};
// Tracks only user-navigated selections recorded in this session so authoritative SQLite
// preferences always beat a stale bootSnapshot seed while preserving in-session navigation.
let sessionSelections: WorkspaceSelections = {};
let saved = selections;
let hydrated = false;
let hydration: Promise<void> | null = null;
let appStateSubscriptionInstalled = false;
let startedOpeningLaunchThreadKey: string | null = null;
let launchLink: Promise<string | null> | null = null;
let launchLinkRead: { readonly url: string | null } | null = null;
const removedEnvironmentIds = new Set<string>();
// The chat a tab switch or a cold start reopened by itself, until the user opens something.
let reopened: WorkspaceSelections["threads"];
let reopenings = 0;
const MAX_REMEMBERED_DRAFT_FLOWS = 32;
const rememberedDraftFlows = new Map<
  string,
  { readonly draftKey: string | null; readonly environmentId: string | null }
>();

function rememberDraftFlow(
  flowKey: string,
  state: { readonly draftKey: string | null; readonly environmentId: string | null },
): void {
  if (state.draftKey === null && state.environmentId === null) return;
  if (rememberedDraftFlows.has(flowKey)) {
    rememberedDraftFlows.delete(flowKey);
  }
  rememberedDraftFlows.set(flowKey, {
    draftKey: state.draftKey,
    environmentId: state.environmentId,
  });
  if (rememberedDraftFlows.size > MAX_REMEMBERED_DRAFT_FLOWS) {
    const oldest = rememberedDraftFlows.keys().next().value;
    if (oldest !== undefined) rememberedDraftFlows.delete(oldest);
  }
}

registerNewTaskFlowUpdatedListener(rememberDraftFlow);

function firstStringParam(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return undefined;
}

function resolveRouteEnvironmentId(key: string | undefined, params: unknown): string | undefined {
  if (params === null || typeof params !== "object") return undefined;
  const record = params as {
    readonly environmentId?: unknown;
    readonly draft?: { readonly draftId?: unknown; readonly environmentId?: unknown } | null;
  };
  if (record.draft !== null && typeof record.draft === "object") {
    const flowKey = key !== undefined ? newTaskFlowKey({ key, params: record }) : undefined;
    const liveFlow = flowKey !== undefined ? readNewTaskFlowState(flowKey) : undefined;
    if (flowKey !== undefined && liveFlow !== undefined) {
      rememberDraftFlow(flowKey, liveFlow);
    }
    const rememberedFlow = flowKey !== undefined ? rememberedDraftFlows.get(flowKey) : undefined;
    const boundDraftKey = liveFlow?.draftKey ?? rememberedFlow?.draftKey ?? null;
    if (boundDraftKey !== null) {
      const fromFlowDraft = resolveComposerDraftEnvironment(boundDraftKey);
      if (fromFlowDraft !== undefined) return fromFlowDraft;
    }
    const routeDraftId = firstStringParam(record.draft.draftId);
    if (routeDraftId !== undefined) {
      const fromRouteDraft = resolveComposerDraftEnvironment(routeDraftId);
      if (fromRouteDraft !== undefined) return fromRouteDraft;
    }
    const boundEnvironmentId = liveFlow?.environmentId ?? rememberedFlow?.environmentId ?? null;
    if (boundEnvironmentId !== null) {
      return boundEnvironmentId;
    }
    return firstStringParam(record.draft.environmentId) ?? firstStringParam(record.environmentId);
  }
  return firstStringParam(record.environmentId);
}

function stripEnvironmentFromSelections(
  current: WorkspaceSelections,
  environmentId: string,
): { readonly changed: boolean; readonly next: WorkspaceSelections } {
  const next: {
    threads?: WorkspaceSelections["threads"];
    pullRequests?: WorkspaceSelections["pullRequests"];
    issues?: WorkspaceSelections["issues"];
    settings?: WorkspaceSelections["settings"];
    settingsKey?: WorkspaceSelections["settingsKey"];
    threadsDraft?: WorkspaceSelections["threadsDraft"];
  } = { ...current };
  let changed = false;
  if (next.threads?.environmentId === environmentId) {
    delete next.threads;
    changed = true;
  }
  if (next.pullRequests?.environmentId === environmentId) {
    delete next.pullRequests;
    changed = true;
  }
  if (next.issues?.environmentId === environmentId) {
    delete next.issues;
    changed = true;
  }
  if (
    resolveRouteEnvironmentId(next.threadsDraft?.key, next.threadsDraft?.params) === environmentId
  ) {
    delete next.threadsDraft;
    changed = true;
  }
  return { changed, next };
}

function stripRemovedEnvironments(input: WorkspaceSelections): WorkspaceSelections {
  let next = input;
  for (const environmentId of removedEnvironmentIds) {
    const stripped = stripEnvironmentFromSelections(next, environmentId);
    if (stripped.changed) next = stripped.next;
  }
  return next;
}

/** Clears live workspace selections belonging to a removed environment so they are never re-persisted. */
export function clearLiveWorkspaceSelectionsForEnvironment(environmentId: string): void {
  removedEnvironmentIds.add(environmentId);
  if (startedOpeningLaunchThreadKey?.startsWith(`${environmentId}:`)) {
    startedOpeningLaunchThreadKey = null;
  }
  const nextSession = stripEnvironmentFromSelections(sessionSelections, environmentId);
  if (nextSession.changed) {
    sessionSelections = nextSession.next;
  }
  const nextSelections = stripEnvironmentFromSelections(selections, environmentId);
  if (nextSelections.changed) {
    const wasSaved = saved === selections;
    selections = nextSelections.next;
    saved = wasSaved
      ? nextSelections.next
      : stripEnvironmentFromSelections(saved, environmentId).next;
  }
}

registerWorkspaceSelectionEnvironmentClearedListener?.(clearLiveWorkspaceSelectionsForEnvironment);

function windowColumnsBeforeMetrics(): boolean | undefined {
  return windowHasColumnsBeforeMetrics({
    isPad: Platform.OS === "ios" && Boolean(Platform.isPad),
    window: Dimensions.get("window"),
    screen: Dimensions.get("screen"),
  });
}

function launchColumnsKnown(): boolean {
  return windowColumnsBeforeMetrics() !== undefined;
}

function normalizeLaunchLink(url: string | null): string | null {
  if (url === null) return null;
  return shouldHandleAppLink(url) ? url : null;
}

function readNativeLaunchURLSync(): { readonly url: string | null } | null {
  try {
    const nativeControls = requireOptionalNativeModule<{
      readonly launchURLNow?: () => string | null | undefined;
    }>("TempoNativeControls");
    const result = nativeControls?.launchURLNow?.();
    if (result === null || typeof result === "string") {
      return { url: normalizeLaunchLink(result) };
    }
  } catch {
    // Fall back to Linking.getInitialURL().
  }
  return null;
}

function maybeStartOpeningLaunchThread(thread: WorkspaceSelections["threads"] | undefined): void {
  if (!REMEMBERS || !thread) return;
  if (windowColumnsBeforeMetrics() === false) return;
  const key = `${thread.environmentId}:${thread.threadId}`;
  if (startedOpeningLaunchThreadKey === key) return;
  startedOpeningLaunchThreadKey = key;
  startOpeningEnvironmentThread(thread.environmentId as EnvironmentId, thread.threadId as ThreadId);
}

function save() {
  const writing = selections;
  if (saved === writing) {
    flushBootSnapshotSync();
    refreshActiveLaunchHint();
    return;
  }
  updateBootSnapshot({
    preferences: { workspaceSelections: withoutRouteKeys(writing) },
  });
  flushBootSnapshotSync();
  refreshActiveLaunchHint();
  // Marked saved only once written, so a failed write is retried on the next background.
  void savePreferencesPatch({ workspaceSelections: writing })
    .then(() => {
      saved = writing;
    })
    .catch(() => undefined);
}

function installBackgroundSaveListener(): void {
  if (appStateSubscriptionInstalled) return;
  appStateSubscriptionInstalled = true;
  AppState.addEventListener("change", (status) => {
    if (status !== "active") save();
  });
}

// Route keys only name routes of the session that wrote them; a saved one would make a tab rebuild
// its page under a stale key, which UIKit animates as a pop and a push.
function withoutRouteKeys(saved: WorkspaceSelections | undefined): WorkspaceSelections {
  const omitKey = <Selection extends { readonly key?: string }>({ key: _, ...rest }: Selection) =>
    rest;
  const {
    threads,
    pullRequests,
    issues,
    settingsKey: _,
    threadsDraft: _draft,
    ...rest
  } = saved ?? {};
  return {
    ...rest,
    ...(threads ? { threads: omitKey(threads) } : {}),
    ...(pullRequests ? { pullRequests: omitKey(pullRequests) } : {}),
    ...(issues ? { issues: omitKey(issues) } : {}),
  };
}

/**
 * Loads the saved selections once; pages visited before it resolves win over saved ones.
 * Synchronously seeds from the boot snapshot when available and begins opening the remembered
 * active thread immediately so both sync and async initial-URL paths overlap thread load with boot.
 */
export function hydrateWorkspaceSelections() {
  if (!REMEMBERS) return Promise.resolve();
  if (!hydrated) {
    const snapshotSelections = readBootSnapshotSync()?.preferences?.workspaceSelections;
    if (snapshotSelections !== undefined) {
      selections = { ...withoutRouteKeys(snapshotSelections), ...sessionSelections };
      saved = selections;
      hydrated = true;
      installBackgroundSaveListener();
      maybeStartOpeningLaunchThread(selections.threads);
    }
  }
  hydration ??= loadPreferences()
    .then((preferences) => {
      const authoritative = stripRemovedEnvironments(
        withoutRouteKeys(preferences.workspaceSelections),
      );
      const next = { ...authoritative, ...sessionSelections };
      selections = next;
      saved = Object.keys(sessionSelections).length === 0 ? next : authoritative;
      hydrated = true;
      installBackgroundSaveListener();
      maybeStartOpeningLaunchThread(selections.threads);
      if (preferences.workspaceSelections !== undefined) {
        updateBootSnapshot({
          preferences: { workspaceSelections: withoutRouteKeys(selections) },
        });
      }
    })
    .catch(() => {
      hydrated = true;
    });
  return hydration;
}

export function currentWorkspaceSelections() {
  return selections;
}

function environmentPresent(environmentId: string): boolean {
  const catalog = appAtomRegistry.get(environmentCatalog.catalogValueAtom);
  if (!catalog.isReady) return false;
  const presentations = appAtomRegistry.get(environmentPresentations.presentationsAtom);
  return presentations instanceof Map && presentations.has(environmentId as EnvironmentId);
}

function routeEnvironmentId(route: NavigationState["routes"][number]): string | undefined {
  return resolveRouteEnvironmentId(route.key, route.params);
}

/**
 * The navigation container's `onReady` and `onStateChange`: remembers the page each tab is
 * showing. The initial state, such as a cold start's reopened chat, reaches only `onReady`.
 */
export function recordWorkspaceSelections(state: NavigationState | undefined) {
  if (!REMEMBERS || !state) return;
  for (const environmentId of removedEnvironmentIds) {
    if (environmentPresent(environmentId)) {
      removedEnvironmentIds.delete(environmentId);
    }
  }
  const activeRoutes = state.routes.slice(0, state.index + 1);
  const routes =
    removedEnvironmentIds.size === 0
      ? activeRoutes
      : activeRoutes.filter((route) => {
          const environmentId = routeEnvironmentId(route);
          return environmentId === undefined || !removedEnvironmentIds.has(environmentId);
        });
  const nextSession = workspaceSelectionsIn(routes, sessionSelections);
  const next = workspaceSelectionsIn(routes, selections);
  // Opening another chat, or anything from the reopened one, makes what is on screen the user's.
  if (reopened && (!sameThread(reopened, next.threads) || threadHasPageOpened(routes, reopened))) {
    reopened = undefined;
  }
  if (nextSession === sessionSelections && next === selections) return;
  sessionSelections = nextSession;
  selections = next;
  updateBootSnapshot({
    preferences: { workspaceSelections: withoutRouteKeys(next) },
  });
  refreshActiveLaunchHint();
}

function sameThread(
  left: { readonly environmentId: string; readonly threadId: string },
  right: { readonly environmentId: string; readonly threadId: string } | undefined,
) {
  return left.environmentId === right?.environmentId && left.threadId === right.threadId;
}

/** Marks the chat a tab switch reopened by itself; see `threadReopenedByTab`. */
export function markWorkspaceThreadReopened(thread: WorkspaceSelections["threads"]) {
  reopened = thread;
  if (thread) reopenings += 1;
}

/** The number of the reopening that put this chat on screen, or null when somebody opened it. */
export function workspaceThreadReopening(environmentId: EnvironmentId, threadId: ThreadId) {
  return reopened !== undefined && sameThread(reopened, { environmentId, threadId })
    ? reopenings
    : null;
}

function environmentRemoved(environmentId: string) {
  const catalog = appAtomRegistry.get(environmentCatalog.catalogValueAtom);
  return (
    catalog.isReady &&
    !appAtomRegistry
      .get(environmentPresentations.presentationsAtom)
      .has(environmentId as EnvironmentId)
  );
}

// The shell can omit idle subagents. Only an explicit removal rules out reopening a missing row.
export const workspaceSelectionCheck: WorkspaceSelectionCheck = {
  thread: (selection) => {
    if (environmentRemoved(selection.environmentId)) return false;
    const environmentId = selection.environmentId as EnvironmentId;
    const threadId = selection.threadId as ThreadId;
    return (
      !appAtomRegistry
        .get(environmentShell.stateValueAtom(environmentId))
        .removedAt.has(threadId) ||
      appAtomRegistry
        .get(environmentThreadShells.environmentThreadIndexAtom(environmentId))
        .has(threadId)
    );
  },
  pullRequest: (selection) => !environmentRemoved(selection.environmentId),
  issue: (selection) => !environmentRemoved(selection.environmentId),
};

// Where the remembered chat was read when its screen closed. Without columns the way to another
// tab pops the chat, so its screen cannot keep the place itself.
let leftPosition:
  | (ThreadWorkGroupScrollPosition & { readonly environmentId: string; readonly threadId: string })
  | undefined;

/** Whether a closing chat screen is the remembered chat of a window without columns. */
export function workspaceThreadKeepsPosition(environmentId: EnvironmentId, threadId: ThreadId) {
  return (
    REMEMBERS &&
    selections.threads !== undefined &&
    sameThread(selections.threads, { environmentId, threadId }) &&
    !workspaceHasColumns()
  );
}

/** Called by the remembered chat's closing screen; no position means it followed the end. */
export function leaveWorkspaceThreadPosition(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  position: ThreadWorkGroupScrollPosition | undefined,
) {
  leftPosition = position && { ...position, environmentId, threadId };
}

/** Where a chat the workspace reopened by itself was read; a chat somebody opened has none. */
export function workspaceThreadReturnPosition(environmentId: EnvironmentId, threadId: ThreadId) {
  return workspaceThreadReopening(environmentId, threadId) !== null &&
    leftPosition !== undefined &&
    sameThread(leftPosition, { environmentId, threadId })
    ? leftPosition
    : undefined;
}

/** Stops reopening a chat its own screen found archived or deleted. */
export function forgetWorkspaceThread(environmentId: EnvironmentId, threadId: ThreadId) {
  const { threads, ...rest } = selections;
  if (threads && sameThread(threads, { environmentId, threadId })) selections = rest;
  if (reopened && sameThread(reopened, { environmentId, threadId })) reopened = undefined;
}

/** Whether the window lays the workspace out in columns, by the rule the layout itself uses. */
export function workspaceHasColumns() {
  const metrics = currentNativeLayoutMetrics();
  const { width, height } = metrics ?? Dimensions.get("window");
  return deriveLayout({
    width,
    height,
    nativeMetrics: metrics,
    nativeWorkspace: nativeWorkspaceColumnsSupportedFor(metrics),
  }).usesSplitView;
}

/** The Settings page a bare `settings` link opens beside the list when there are columns. */
export function settingsLinkPage() {
  return REMEMBERS && workspaceHasColumns() ? rememberedSettingsPage(selections) : undefined;
}

/** Whether a cold start without a link opens on the list, known before the saved selections are. */
export function launchOpensOnList(): boolean {
  if (!REMEMBERS) return true;
  const knownWidth = currentNativeLayoutMetrics()?.width ?? Dimensions.get("window").width;
  return !(Platform.OS === "ios" && Platform.isPad) && knownWidth < 600;
}

/**
 * The link that launched the app, if any. Reads synchronously from TempoNativeControls when
 * available, falling back to `Linking.getInitialURL().catch(() => null)`, and starts hydrating
 * saved workspace selections in parallel.
 */
export function readLaunchLink(): Promise<string | null> {
  if (launchLink === null) {
    const nativeSync = readNativeLaunchURLSync();
    if (nativeSync !== null) {
      launchLinkRead = nativeSync;
      launchLink = Promise.resolve(nativeSync.url);
    } else {
      launchLink = Linking.getInitialURL()
        .then(normalizeLaunchLink)
        .catch(() => null);
      void launchLink.then((url) => {
        launchLinkRead = { url };
      });
    }
    void hydrateWorkspaceSelections();
  }
  return launchLink;
}

function reopenedThreadURL(): string | null {
  const thread = selections.threads;
  if (!thread || !workspaceHasColumns() || !workspaceSelectionCheck.thread(thread)) return null;
  markWorkspaceThreadReopened(thread);
  // createURL runs encodeURI over its path, which would encode each segment a second time.
  return `${Linking.createURL("/")}threads/${encodeURIComponent(thread.environmentId)}/${encodeURIComponent(thread.threadId)}`;
}

/**
 * Where a cold start without a link opens. A window that starts with columns reopens the last
 * chat beside the list instead of an empty detail column; a compact window opens on the list.
 * It waits for the first layout metrics as long as the workspace itself does, except where the
 * window's size alone answers, such as a phone's narrow window or a full-screen iPad.
 */
export async function launchWorkspaceURL(): Promise<string | null> {
  if (launchOpensOnList()) return null;
  const metrics = launchColumnsKnown() ? null : firstNativeLayoutMetrics(NATIVE_METRICS_TIMEOUT_MS);
  await hydrateWorkspaceSelections();
  if (!selections.threads) return null;
  maybeStartOpeningLaunchThread(selections.threads);
  await metrics;
  return reopenedThreadURL();
}

/**
 * The cold start's initial URL when every answer it needs is already in memory, so the navigation
 * container renders its screens in its first pass; undefined while one is still on its way. A
 * launch link stays asynchronous: parsing it can alert or connect, which must not run in a render.
 */
export function launchURLNow(): string | null | undefined {
  if (launchLinkRead === null) {
    const nativeSync = readNativeLaunchURLSync();
    if (nativeSync !== null) {
      launchLinkRead = nativeSync;
      launchLink ??= Promise.resolve(nativeSync.url);
    }
  }
  if (REMEMBERS && !hydrated) {
    void hydrateWorkspaceSelections();
  }
  if (launchLinkRead?.url !== null) return undefined;
  if (!REMEMBERS || (hydrated && !selections.threads)) return null;
  if (!hydrated || (!launchColumnsKnown() && currentNativeLayoutMetrics() === null)) {
    return undefined;
  }
  maybeStartOpeningLaunchThread(selections.threads);
  return reopenedThreadURL();
}

/** Whether the workspace shows its first detail page, directly above its list. */
export function firstWorkspaceDetailOpen(navigation: RootStackNavigation) {
  const state = rootStackState(navigation);
  if (!state) return false;
  const { workspace, overlays } = workspaceRoutesOf(state.routes.slice(0, state.index + 1));
  const list = (name: string | undefined) => name === "Home" || name === "Settings";
  return overlays.length === 0 && !list(workspace.at(-1)?.name) && list(workspace.at(-2)?.name);
}

/** Resets module-level launch state for isolated unit tests. */
export function resetWorkspaceSelectionStoreForTests(): void {
  selections = {};
  sessionSelections = {};
  saved = selections;
  hydrated = false;
  hydration = null;
  appStateSubscriptionInstalled = false;
  startedOpeningLaunchThreadKey = null;
  launchLink = null;
  launchLinkRead = null;
  removedEnvironmentIds.clear();
  rememberedDraftFlows.clear();
  reopened = undefined;
  reopenings = 0;
  leftPosition = undefined;
}
