import {
  HostPressureDismissal,
  type HostPressureDismissals,
} from "@drgloo/client-runtime/host-pressure-dismissals";
import {
  ScoutColor,
  ScoutExpression,
  normalizeChatPet,
  type ChatPetPreferences,
} from "@drgloo/contracts/settings";
import { ThreadSwipePreferences } from "@drgloo/client-runtime/state/thread-list";
import { EnvironmentId, ProjectId } from "@drgloo/contracts/baseSchemas";
import { IssueInvolvement, IssueListSort, IssueListState } from "@drgloo/contracts/issue";
import type { ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { PullRequestMergeMethod } from "@drgloo/contracts/pullRequest";
import {
  type DiffColorScheme,
  type SidebarProjectGroupingMode,
  ToolCallVisibility,
} from "@drgloo/contracts/settings";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { SavedViewIdentity } from "@drgloo/client-runtime/saved-views";
import { readSearchQueryHistory } from "@drgloo/client-runtime/search-query-history";
import {
  PullRequestListControls,
  PullRequestSavedView,
} from "@drgloo/client-runtime/pull-request-list";
import { ReviewPromptHistory } from "@drgloo/client-runtime/app-store";
import type { AndroidNavigationStyle } from "../lib/androidNavigationStyle";
import type { MobileFontId, MobileMonoFontId } from "../lib/fontFamilies";
import type { ComposerEnterBehavior } from "../lib/composerEnterBehavior";
import type { FollowUpBehavior } from "../lib/followUpBehavior";
import type { ReviewDefaultSection } from "../features/review/reviewModel";
import { isMicrophoneKind, type MicrophoneEntry } from "../lib/microphonePriority";
import type { ThemeDefinition } from "@drgloo/shared/themePalettes";
import {
  customMobileThemeId,
  isMobileThemeId,
  readSavedMobileThemes,
  type MobileThemeId,
  type MobileThemeMode,
} from "../lib/mobileTheme";
import {
  normalizeWallpaperAnimate,
  normalizeWallpaperDim,
  normalizeWallpaperSource,
  type WallpaperSource,
} from "../lib/wallpaperPreferences";
import { resolveComposerDraftEnvironment } from "../state/new-task-draft-key";
import {
  readBootSnapshotSync,
  updateBootSnapshot,
  type BootSnapshotPreferences,
} from "./boot-snapshot";
import * as MobileDatabase from "./mobile-database-service";
import * as MobileSecureStorage from "./mobile-secure-storage";
import { MobileStorageDecodeError, MobileStorageEncodeError } from "./mobile-storage";

const PREFERENCES_KEY = "tempo.preferences";
const PREFERENCES_FALLBACK_KEY = "tempo.preferences.fallback";
const encodeJson = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

export { PullRequestListControls, PullRequestSavedView };
const isScoutColor = Schema.is(ScoutColor);
const isScoutExpression = Schema.is(ScoutExpression);
const isThreadSwipePreferences = Schema.is(ThreadSwipePreferences);
const isPullRequestSavedView = Schema.is(PullRequestSavedView);

export const IssueSavedView = Schema.Struct({
  ...SavedViewIdentity.fields,
  query: Schema.String,
  state: IssueListState,
  involvement: IssueInvolvement,
  sort: IssueListSort,
  labels: Schema.Array(Schema.String),
  assignee: Schema.NullOr(
    Schema.Struct({ login: Schema.String, name: Schema.NullOr(Schema.String) }),
  ),
  projectId: Schema.optional(ProjectId),
  projectEnvironmentId: Schema.optional(EnvironmentId),
});
export type IssueSavedView = typeof IssueSavedView.Type;
const isIssueSavedView = Schema.is(IssueSavedView);
const isHostPressureDismissal = Schema.is(HostPressureDismissal);
const isReviewPromptHistory = Schema.is(ReviewPromptHistory);

const ThreadListFilters = Schema.Struct({
  environmentId: Schema.NullOr(EnvironmentId),
  projectKey: Schema.NullOr(Schema.String),
});
export type ThreadListFilters = typeof ThreadListFilters.Type;

const PullRequestListPreferences = Schema.Struct({
  environmentId: Schema.NullOr(Schema.String),
  controls: Schema.Record(Schema.String, PullRequestListControls),
});
export type PullRequestListPreferences = typeof PullRequestListPreferences.Type;

/**
 * The page each workspace tab last showed, reopened when the tab returns with columns. `key` is
 * that page's route key: reopening under the same key reuses the screen a tab kept mounted.
 */
const WorkspaceSelections = Schema.Struct({
  threads: Schema.optional(
    Schema.Struct({
      environmentId: Schema.String,
      threadId: Schema.String,
      key: Schema.optional(Schema.String),
    }),
  ),
  pullRequests: Schema.optional(
    Schema.Struct({
      environmentId: Schema.String,
      projectId: Schema.String,
      repository: Schema.String,
      number: Schema.Number,
      host: Schema.optional(Schema.String),
      key: Schema.optional(Schema.String),
    }),
  ),
  issues: Schema.optional(
    Schema.Struct({
      environmentId: Schema.String,
      projectId: Schema.String,
      tracker: Schema.String,
      host: Schema.optional(Schema.String),
      scope: Schema.String,
      issueKey: Schema.String,
      key: Schema.optional(Schema.String),
    }),
  ),
  settings: Schema.optional(Schema.String),
  settingsKey: Schema.optional(Schema.String),
  /** A draft the threads tab showed after its last chat; only meaningful in its session. */
  threadsDraft: Schema.optional(Schema.Struct({ key: Schema.String, params: Schema.Unknown })),
});
export type WorkspaceSelections = typeof WorkspaceSelections.Type;

function firstStringParam(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return undefined;
}

function draftEnvironmentId(params: unknown): string | undefined {
  if (params === null || typeof params !== "object") return undefined;
  const record = params as {
    readonly environmentId?: unknown;
    readonly draft?: { readonly draftId?: unknown; readonly environmentId?: unknown } | null;
  };
  if (record.draft !== null && typeof record.draft === "object") {
    const routeDraftId = firstStringParam(record.draft.draftId);
    if (routeDraftId !== undefined) {
      const fromDraft = resolveComposerDraftEnvironment(routeDraftId);
      if (fromDraft !== undefined) return fromDraft;
    }
    return firstStringParam(record.draft.environmentId) ?? firstStringParam(record.environmentId);
  }
  return firstStringParam(record.environmentId);
}

export function stripWorkspaceSelectionsForEnvironment(
  selections: WorkspaceSelections,
  environmentId: string,
): { readonly changed: boolean; readonly next: WorkspaceSelections } {
  const next: {
    threads?: WorkspaceSelections["threads"];
    pullRequests?: WorkspaceSelections["pullRequests"];
    issues?: WorkspaceSelections["issues"];
    settings?: WorkspaceSelections["settings"];
    settingsKey?: WorkspaceSelections["settingsKey"];
    threadsDraft?: WorkspaceSelections["threadsDraft"];
  } = { ...selections };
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
  if (draftEnvironmentId(next.threadsDraft?.params) === environmentId) {
    delete next.threadsDraft;
    changed = true;
  }
  return { changed, next };
}

const PullRequestActivityVisibility = Schema.Struct({
  bots: Schema.Boolean,
  resolved: Schema.Boolean,
});
export type PullRequestActivityVisibility = typeof PullRequestActivityVisibility.Type;

const isThreadListFilters = Schema.is(ThreadListFilters);
const isPullRequestActivityVisibility = Schema.is(PullRequestActivityVisibility);
const isWorkspaceSelections = Schema.is(WorkspaceSelections);
const isPullRequestListPreferences = Schema.is(PullRequestListPreferences);
const ThreadProject = Schema.Struct({
  environmentId: Schema.NonEmptyString,
  projectId: Schema.NonEmptyString,
});
const isThreadProject = Schema.is(ThreadProject);

export interface Preferences {
  readonly navigationTabOrder?: readonly string[];
  readonly hiddenNavigationTabs?: readonly string[];
  /** Whether pull requests or issues last held the tab bar slot they share. */
  readonly sharedSlotTab?: "pullRequests" | "issues";
  readonly pullRequestHideTestFiles?: boolean;
  readonly pullRequestHideViewedFiles?: boolean;
  /** Which hidden-by-default PR activity is shown: bot comments and resolved or dismissed ones. */
  readonly pullRequestActivityVisibility?: PullRequestActivityVisibility;
  readonly pullRequestNewestFirst?: boolean;
  readonly pullRequestMergeMethod?: PullRequestMergeMethod;
  readonly liveActivitiesEnabled?: boolean;
  /** Push only approvals, questions and failures; finished turns stay quiet. */
  readonly notificationsOnlyWhenNeeded?: boolean;
  readonly themeId?: MobileThemeId;
  readonly lightThemeId?: MobileThemeId;
  readonly darkThemeId?: MobileThemeId;
  /** Themes added on this device; the theme ids name them as `custom:<id>`. */
  readonly customThemes?: ReadonlyArray<ThemeDefinition>;
  readonly themeMode?: MobileThemeMode;
  readonly androidNavigationStyle?: AndroidNavigationStyle;
  readonly wallpaper?: WallpaperSource | null;
  readonly wallpaperAnimate?: boolean;
  readonly wallpaperDim?: number;
  /** The iPhone model that last ran the app without a hinge; see `createHingeMemory`. */
  readonly hingelessDeviceModel?: string | null;
  readonly baseFontSize?: number;
  readonly fontId?: MobileFontId;
  readonly monoFontId?: MobileMonoFontId;
  readonly terminalFontSize?: number | null;
  readonly markdownFontSize?: number;
  readonly codeFontSize?: number | null;
  readonly codeWordBreak?: boolean;
  readonly scoutAuto?: boolean;
  readonly scoutColor?: ScoutColor;
  readonly scoutExpression?: ScoutExpression;
  readonly chatPet?: ChatPetPreferences;
  readonly diffIgnoreWhitespace?: boolean;
  readonly diffFilesCollapsed?: boolean;
  readonly diffColorScheme?: DiffColorScheme;
  readonly usageLimitsShowUsed?: boolean;
  readonly mathRenderingEnabled?: boolean;
  readonly connectOnboardingOptOutAccounts?: ReadonlyArray<string>;
  readonly collapsedProjectGroups?: readonly string[];
  readonly dismissedDatabaseStorageNotices?: readonly string[];
  /** Per host, when the newest linked remote device this phone has announced first signed in. */
  readonly connectDevicesSeenThrough?: Readonly<Record<string, number>>;
  /** The store release whose update notice was swiped away. */
  readonly dismissedStoreUpdate?: string;
  readonly reviewPrompt?: ReviewPromptHistory;
  readonly hostPressureDismissals?: HostPressureDismissals;
  /** Hardware-keyboard Return behavior in the composer. */
  readonly composerEnterBehavior?: ComposerEnterBehavior;
  readonly followUpBehavior?: FollowUpBehavior;
  readonly reviewDefaultSection?: ReviewDefaultSection;
  /** Unset means off: haptic ticks stay silent until opted in. */
  readonly streamingHapticsEnabled?: boolean;
  /** Unset means on: attached images scale down to 2000px on the longest edge unless turned off. */
  readonly resizeImageAttachments?: boolean;
  /** The client `language` setting: a locale code or "system". Unset means English. */
  readonly language?: string;
  readonly microphones?: ReadonlyArray<MicrophoneEntry>;
  readonly dictationEnabled?: boolean;
  readonly rawAudioEnabled?: boolean;
  readonly projectGroupingEnabled?: boolean;
  readonly projectGroupingMode?: SidebarProjectGroupingMode;
  readonly toolCallVisibility?: ToolCallVisibility;
  /** Unset means off; on, a thread opens at its last user message instead of its end. */
  readonly openThreadsAtLastUserMessage?: boolean;
  readonly threadSwipes?: ThreadSwipePreferences;
  /** Thread list card layout, stored like the web client's `sidebarRowLayout`. */
  readonly threadRowLayout?: Readonly<Record<string, ReadonlyArray<string>>>;
  /** When `threadRowLayout` was last set here or by an agent; only newer agent sets apply. */
  readonly threadRowLayoutSetAt?: string;
  readonly workingShelfEnabled?: boolean;
  readonly boringSidebarEnabled?: boolean;
  readonly foldBackgroundUpdates?: boolean;
  /** Set once the Labs page's experimental-features notice is dismissed. */
  readonly labsWarningAccepted?: boolean;
  /** The kind of question the Workflows tab's Needs you list was last narrowed to. */
  readonly workflowQuestionKind?: string;
  readonly useLastProjectForNewThreads?: boolean;
  readonly lastThreadProject?: typeof ThreadProject.Type;
  readonly modelFavorites?: ReadonlyArray<{
    readonly provider: ProviderInstanceId;
    readonly model: string;
  }>;
  readonly threadListSettledShelfExpanded?: boolean;
  readonly threadListSnoozedShelfExpanded?: boolean;
  readonly threadListWorkingShelfExpanded?: boolean;
  readonly threadListCollapsedProjectFolders?: readonly string[];
  /** Thread groups collapsed or expanded away from how their section starts. */
  readonly threadListToggledGroups?: readonly string[];
  readonly threadListFilters?: ThreadListFilters;
  readonly threadSearchHistory?: ReadonlyArray<string>;
  readonly pullRequestListFilters?: PullRequestListPreferences;
  readonly workspaceSelections?: WorkspaceSelections;
  readonly pullRequestSavedViews?: ReadonlyArray<PullRequestSavedView>;
  readonly issueSavedViews?: ReadonlyArray<IssueSavedView>;
}

export class MobilePreferencesLoadError extends Schema.TaggedError<MobilePreferencesLoadError>()(
  "MobilePreferencesLoadError",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return "Failed to load mobile preferences.";
  }
}

export class MobilePreferencesSaveError extends Schema.TaggedError<MobilePreferencesSaveError>()(
  "MobilePreferencesSaveError",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return "Failed to save mobile preferences.";
  }
}

const isMobilePreferencesSaveError = Schema.is(MobilePreferencesSaveError);

interface PreferencesFallback {
  readonly payload: string;
  readonly updatedAt: number;
  readonly preferences: Preferences;
}

export class MobilePreferencesStore extends Context.Service<
  MobilePreferencesStore,
  {
    readonly load: Effect.Effect<Preferences, MobilePreferencesLoadError>;
    readonly reconcileFallback: Effect.Effect<
      Option.Option<Preferences>,
      MobilePreferencesLoadError
    >;
    readonly savePatch: (
      patch: Partial<Preferences>,
    ) => Effect.Effect<Preferences, MobilePreferencesSaveError>;
    /**
     * For what the app notices by itself: saves nothing unless the stored preferences were read
     * without an error. After a failed read it would replace all of them, which the user may not see.
     */
    readonly saveNoticed: (
      patch: Partial<Preferences>,
    ) => Effect.Effect<void, MobilePreferencesSaveError>;
    readonly update: (
      transform: (current: Preferences) => Partial<Preferences>,
    ) => Effect.Effect<Preferences, MobilePreferencesSaveError>;
  }
>()("@drgloo/mobile/persistence/mobile-preferences/MobilePreferencesStore") {}

let cacheResetEpoch = 0;

/** Invalidates in-memory cached preferences across singleton test runtimes. */
export function resetMobilePreferencesCacheForTests(): void {
  cacheResetEpoch += 1;
}

const isToolCallVisibility = Schema.is(ToolCallVisibility);
const isPullRequestMergeMethod = Schema.is(PullRequestMergeMethod);

function sanitizePreferences(parsed: Preferences): Preferences {
  const preferences: {
    navigationTabOrder?: readonly string[];
    hiddenNavigationTabs?: readonly string[];
    sharedSlotTab?: "pullRequests" | "issues";
    pullRequestHideTestFiles?: boolean;
    pullRequestHideViewedFiles?: boolean;
    pullRequestActivityVisibility?: PullRequestActivityVisibility;
    pullRequestNewestFirst?: boolean;
    pullRequestMergeMethod?: PullRequestMergeMethod;
    liveActivitiesEnabled?: boolean;
    notificationsOnlyWhenNeeded?: boolean;
    themeId?: MobileThemeId;
    lightThemeId?: MobileThemeId;
    darkThemeId?: MobileThemeId;
    customThemes?: ReadonlyArray<ThemeDefinition>;
    themeMode?: MobileThemeMode;
    androidNavigationStyle?: AndroidNavigationStyle;
    wallpaper?: WallpaperSource | null;
    wallpaperAnimate?: boolean;
    wallpaperDim?: number;
    hingelessDeviceModel?: string;
    baseFontSize?: number;
    fontId?: MobileFontId;
    monoFontId?: MobileMonoFontId;
    terminalFontSize?: number | null;
    markdownFontSize?: number;
    codeFontSize?: number | null;
    codeWordBreak?: boolean;
    scoutAuto?: boolean;
    scoutColor?: ScoutColor;
    scoutExpression?: ScoutExpression;
    chatPet?: ChatPetPreferences;
    diffIgnoreWhitespace?: boolean;
    diffFilesCollapsed?: boolean;
    diffColorScheme?: DiffColorScheme;
    usageLimitsShowUsed?: boolean;
    mathRenderingEnabled?: boolean;
    connectOnboardingOptOutAccounts?: ReadonlyArray<string>;
    collapsedProjectGroups?: readonly string[];
    connectDevicesSeenThrough?: Readonly<Record<string, number>>;
    hostPressureDismissals?: HostPressureDismissals;
    dismissedStoreUpdate?: string;
    reviewPrompt?: ReviewPromptHistory;
    composerEnterBehavior?: ComposerEnterBehavior;
    followUpBehavior?: FollowUpBehavior;
    reviewDefaultSection?: ReviewDefaultSection;
    streamingHapticsEnabled?: boolean;
    resizeImageAttachments?: boolean;
    language?: string;
    microphones?: ReadonlyArray<MicrophoneEntry>;
    dictationEnabled?: boolean;
    rawAudioEnabled?: boolean;
    projectGroupingEnabled?: boolean;
    projectGroupingMode?: SidebarProjectGroupingMode;
    toolCallVisibility?: ToolCallVisibility;
    openThreadsAtLastUserMessage?: boolean;
    threadSwipes?: ThreadSwipePreferences;
    threadRowLayout?: Readonly<Record<string, ReadonlyArray<string>>>;
    threadRowLayoutSetAt?: string;
    workingShelfEnabled?: boolean;
    boringSidebarEnabled?: boolean;
    foldBackgroundUpdates?: boolean;
    labsWarningAccepted?: boolean;
    workflowQuestionKind?: string;
    useLastProjectForNewThreads?: boolean;
    lastThreadProject?: typeof ThreadProject.Type;
    modelFavorites?: Preferences["modelFavorites"];
    threadListSettledShelfExpanded?: boolean;
    threadListSnoozedShelfExpanded?: boolean;
    threadListWorkingShelfExpanded?: boolean;
    threadListCollapsedProjectFolders?: readonly string[];
    threadListToggledGroups?: readonly string[];
    threadListFilters?: ThreadListFilters;
    threadSearchHistory?: ReadonlyArray<string>;
    pullRequestListFilters?: PullRequestListPreferences;
    workspaceSelections?: WorkspaceSelections;
    pullRequestSavedViews?: ReadonlyArray<PullRequestSavedView>;
    issueSavedViews?: ReadonlyArray<IssueSavedView>;
  } = {};

  if (Array.isArray(parsed.hiddenNavigationTabs)) {
    preferences.hiddenNavigationTabs = parsed.hiddenNavigationTabs.filter(
      (tab): tab is string => typeof tab === "string",
    );
  }

  if (Array.isArray(parsed.navigationTabOrder)) {
    preferences.navigationTabOrder = parsed.navigationTabOrder.filter(
      (tab): tab is string => typeof tab === "string",
    );
  }

  if (parsed.sharedSlotTab === "pullRequests" || parsed.sharedSlotTab === "issues") {
    preferences.sharedSlotTab = parsed.sharedSlotTab;
  }

  if (typeof parsed.pullRequestHideTestFiles === "boolean") {
    preferences.pullRequestHideTestFiles = parsed.pullRequestHideTestFiles;
  }

  if (typeof parsed.pullRequestHideViewedFiles === "boolean") {
    preferences.pullRequestHideViewedFiles = parsed.pullRequestHideViewedFiles;
  }

  if (isPullRequestActivityVisibility(parsed.pullRequestActivityVisibility)) {
    preferences.pullRequestActivityVisibility = parsed.pullRequestActivityVisibility;
  }
  if (typeof parsed.pullRequestNewestFirst === "boolean") {
    preferences.pullRequestNewestFirst = parsed.pullRequestNewestFirst;
  }

  if (isPullRequestMergeMethod(parsed.pullRequestMergeMethod)) {
    preferences.pullRequestMergeMethod = parsed.pullRequestMergeMethod;
  }

  if (typeof parsed.liveActivitiesEnabled === "boolean") {
    preferences.liveActivitiesEnabled = parsed.liveActivitiesEnabled;
  }
  if (typeof parsed.notificationsOnlyWhenNeeded === "boolean") {
    preferences.notificationsOnlyWhenNeeded = parsed.notificationsOnlyWhenNeeded;
  }
  if (parsed.customThemes !== undefined) {
    preferences.customThemes = readSavedMobileThemes(parsed.customThemes);
  }
  if (isMobileThemeId(parsed.themeId)) preferences.themeId = parsed.themeId;
  if (isMobileThemeId(parsed.lightThemeId)) preferences.lightThemeId = parsed.lightThemeId;
  if (isMobileThemeId(parsed.darkThemeId)) preferences.darkThemeId = parsed.darkThemeId;
  if (
    parsed.themeMode === "system" ||
    parsed.themeMode === "light" ||
    parsed.themeMode === "dark"
  ) {
    preferences.themeMode = parsed.themeMode;
  }
  if (parsed.androidNavigationStyle === "one-ui" || parsed.androidNavigationStyle === "material") {
    preferences.androidNavigationStyle = parsed.androidNavigationStyle;
  }
  const wallpaper = normalizeWallpaperSource(parsed.wallpaper);
  if (wallpaper !== null || parsed.wallpaper === null) {
    preferences.wallpaper = wallpaper;
  }
  if (typeof parsed.wallpaperAnimate === "boolean") {
    preferences.wallpaperAnimate = normalizeWallpaperAnimate(parsed.wallpaperAnimate);
  }
  if (typeof parsed.wallpaperDim === "number") {
    preferences.wallpaperDim = normalizeWallpaperDim(parsed.wallpaperDim);
  }
  if (typeof parsed.hingelessDeviceModel === "string") {
    preferences.hingelessDeviceModel = parsed.hingelessDeviceModel;
  }
  if (typeof parsed.baseFontSize === "number") preferences.baseFontSize = parsed.baseFontSize;
  if (parsed.fontId === "system" || parsed.fontId === "dm-sans") preferences.fontId = parsed.fontId;
  if (parsed.monoFontId === "system" || parsed.monoFontId === "meslo") {
    preferences.monoFontId = parsed.monoFontId;
  }
  if (typeof parsed.terminalFontSize === "number" || parsed.terminalFontSize === null) {
    preferences.terminalFontSize = parsed.terminalFontSize;
  }
  if (typeof parsed.markdownFontSize === "number") {
    preferences.markdownFontSize = parsed.markdownFontSize;
  }
  if (typeof parsed.codeFontSize === "number" || parsed.codeFontSize === null) {
    preferences.codeFontSize = parsed.codeFontSize;
  }
  if (typeof parsed.codeWordBreak === "boolean") preferences.codeWordBreak = parsed.codeWordBreak;
  if (typeof parsed.scoutAuto === "boolean") preferences.scoutAuto = parsed.scoutAuto;
  if (isScoutColor(parsed.scoutColor)) preferences.scoutColor = parsed.scoutColor;
  if (isScoutExpression(parsed.scoutExpression))
    preferences.scoutExpression = parsed.scoutExpression;
  if (typeof parsed.diffIgnoreWhitespace === "boolean")
    preferences.diffIgnoreWhitespace = parsed.diffIgnoreWhitespace;
  if (typeof parsed.diffFilesCollapsed === "boolean")
    preferences.diffFilesCollapsed = parsed.diffFilesCollapsed;
  if (parsed.diffColorScheme === "red-green" || parsed.diffColorScheme === "blue-orange")
    preferences.diffColorScheme = parsed.diffColorScheme;
  if (typeof parsed.usageLimitsShowUsed === "boolean")
    preferences.usageLimitsShowUsed = parsed.usageLimitsShowUsed;
  if (typeof parsed.mathRenderingEnabled === "boolean")
    preferences.mathRenderingEnabled = parsed.mathRenderingEnabled;
  if (Array.isArray(parsed.connectOnboardingOptOutAccounts)) {
    preferences.connectOnboardingOptOutAccounts = parsed.connectOnboardingOptOutAccounts.filter(
      (account): account is string => typeof account === "string",
    );
  }

  if (parsed.chatPet !== undefined) {
    preferences.chatPet = normalizeChatPet(parsed.chatPet);
  }
  if (Array.isArray(parsed.collapsedProjectGroups)) {
    preferences.collapsedProjectGroups = parsed.collapsedProjectGroups.filter(
      (key): key is string => typeof key === "string",
    );
  }
  if (
    typeof parsed.connectDevicesSeenThrough === "object" &&
    parsed.connectDevicesSeenThrough !== null
  ) {
    preferences.connectDevicesSeenThrough = Object.fromEntries(
      Object.entries(parsed.connectDevicesSeenThrough).filter(
        (entry): entry is [string, number] => typeof entry[1] === "number",
      ),
    );
  }
  if (Array.isArray(parsed.hostPressureDismissals)) {
    preferences.hostPressureDismissals =
      parsed.hostPressureDismissals.filter(isHostPressureDismissal);
  }
  if (typeof parsed.dismissedStoreUpdate === "string") {
    preferences.dismissedStoreUpdate = parsed.dismissedStoreUpdate;
  }
  if (isReviewPromptHistory(parsed.reviewPrompt)) {
    preferences.reviewPrompt = parsed.reviewPrompt;
  }
  if (parsed.composerEnterBehavior === "send" || parsed.composerEnterBehavior === "newline") {
    preferences.composerEnterBehavior = parsed.composerEnterBehavior;
  }
  if (parsed.followUpBehavior === "queue" || parsed.followUpBehavior === "steer") {
    preferences.followUpBehavior = parsed.followUpBehavior;
  }
  if (
    parsed.reviewDefaultSection === "branch-range" ||
    parsed.reviewDefaultSection === "working-tree" ||
    parsed.reviewDefaultSection === "latest-turn"
  ) {
    preferences.reviewDefaultSection = parsed.reviewDefaultSection;
  }
  if (typeof parsed.streamingHapticsEnabled === "boolean") {
    preferences.streamingHapticsEnabled = parsed.streamingHapticsEnabled;
  }
  if (typeof parsed.resizeImageAttachments === "boolean") {
    preferences.resizeImageAttachments = parsed.resizeImageAttachments;
  }
  if (typeof parsed.language === "string") preferences.language = parsed.language;
  if (typeof parsed.dictationEnabled === "boolean") {
    preferences.dictationEnabled = parsed.dictationEnabled;
  }
  if (typeof parsed.rawAudioEnabled === "boolean") {
    preferences.rawAudioEnabled = parsed.rawAudioEnabled;
  }
  if (Array.isArray(parsed.microphones)) {
    preferences.microphones = parsed.microphones.flatMap((entry): MicrophoneEntry[] => {
      if (typeof entry !== "object" || entry === null || !isMicrophoneKind(entry.kind)) return [];
      if (!("uid" in entry)) return [{ kind: entry.kind }];
      return typeof entry.uid === "string" && typeof entry.name === "string"
        ? [{ kind: entry.kind, uid: entry.uid, name: entry.name }]
        : [];
    });
  }
  if (typeof parsed.projectGroupingEnabled === "boolean") {
    preferences.projectGroupingEnabled = parsed.projectGroupingEnabled;
  }
  if (
    parsed.projectGroupingMode === "repository" ||
    parsed.projectGroupingMode === "repository_path" ||
    parsed.projectGroupingMode === "separate"
  ) {
    preferences.projectGroupingMode = parsed.projectGroupingMode;
  }
  if (isToolCallVisibility(parsed.toolCallVisibility)) {
    preferences.toolCallVisibility = parsed.toolCallVisibility;
  }
  if (typeof parsed.openThreadsAtLastUserMessage === "boolean") {
    preferences.openThreadsAtLastUserMessage = parsed.openThreadsAtLastUserMessage;
  }
  if (isThreadSwipePreferences(parsed.threadSwipes)) {
    preferences.threadSwipes = parsed.threadSwipes;
  }
  if (typeof parsed.threadRowLayout === "object" && parsed.threadRowLayout !== null) {
    preferences.threadRowLayout = Object.fromEntries(
      Object.entries(parsed.threadRowLayout).flatMap(([line, ids]) =>
        Array.isArray(ids) ? [[line, ids.filter((id) => typeof id === "string")]] : [],
      ),
    );
  }
  if (typeof parsed.threadRowLayoutSetAt === "string") {
    preferences.threadRowLayoutSetAt = parsed.threadRowLayoutSetAt;
  }
  if (typeof parsed.workingShelfEnabled === "boolean") {
    preferences.workingShelfEnabled = parsed.workingShelfEnabled;
  }
  if (typeof parsed.boringSidebarEnabled === "boolean") {
    preferences.boringSidebarEnabled = parsed.boringSidebarEnabled;
  }
  if (typeof parsed.foldBackgroundUpdates === "boolean") {
    preferences.foldBackgroundUpdates = parsed.foldBackgroundUpdates;
  }
  if (typeof parsed.labsWarningAccepted === "boolean") {
    preferences.labsWarningAccepted = parsed.labsWarningAccepted;
  }
  if (typeof parsed.workflowQuestionKind === "string") {
    preferences.workflowQuestionKind = parsed.workflowQuestionKind;
  }
  if (typeof parsed.useLastProjectForNewThreads === "boolean") {
    preferences.useLastProjectForNewThreads = parsed.useLastProjectForNewThreads;
  }
  if (isThreadProject(parsed.lastThreadProject)) {
    preferences.lastThreadProject = parsed.lastThreadProject;
  }
  if (Array.isArray(parsed.modelFavorites)) {
    preferences.modelFavorites = parsed.modelFavorites.filter(
      (favorite) =>
        typeof favorite === "object" &&
        favorite !== null &&
        typeof favorite.provider === "string" &&
        favorite.provider.length > 0 &&
        typeof favorite.model === "string" &&
        favorite.model.trim().length > 0,
    );
  }
  if (typeof parsed.threadListSettledShelfExpanded === "boolean") {
    preferences.threadListSettledShelfExpanded = parsed.threadListSettledShelfExpanded;
  }
  if (typeof parsed.threadListSnoozedShelfExpanded === "boolean") {
    preferences.threadListSnoozedShelfExpanded = parsed.threadListSnoozedShelfExpanded;
  }
  if (typeof parsed.threadListWorkingShelfExpanded === "boolean") {
    preferences.threadListWorkingShelfExpanded = parsed.threadListWorkingShelfExpanded;
  }
  const uniqueKeys = (keys: readonly unknown[]) => [
    ...new Set(keys.filter((key): key is string => typeof key === "string" && key.length > 0)),
  ];
  if (Array.isArray(parsed.threadListCollapsedProjectFolders)) {
    preferences.threadListCollapsedProjectFolders = uniqueKeys(
      parsed.threadListCollapsedProjectFolders,
    );
  }
  if (Array.isArray(parsed.threadListToggledGroups)) {
    preferences.threadListToggledGroups = uniqueKeys(parsed.threadListToggledGroups);
  }
  if (isThreadListFilters(parsed.threadListFilters)) {
    preferences.threadListFilters = parsed.threadListFilters;
  }
  if (Array.isArray(parsed.threadSearchHistory)) {
    preferences.threadSearchHistory = readSearchQueryHistory(parsed.threadSearchHistory);
  }
  if (isPullRequestListPreferences(parsed.pullRequestListFilters)) {
    preferences.pullRequestListFilters = parsed.pullRequestListFilters;
  }
  if (isWorkspaceSelections(parsed.workspaceSelections)) {
    preferences.workspaceSelections = parsed.workspaceSelections;
  }
  if (Array.isArray(parsed.pullRequestSavedViews)) {
    preferences.pullRequestSavedViews = parsed.pullRequestSavedViews.filter(isPullRequestSavedView);
  }
  if (Array.isArray(parsed.issueSavedViews)) {
    preferences.issueSavedViews = parsed.issueSavedViews.filter(isIssueSavedView);
  }
  return preferences;
}

export function extractBootSnapshotPreferences(preferences: Preferences): BootSnapshotPreferences {
  const shelfPreferences = {
    ...(preferences.workingShelfEnabled !== undefined
      ? { workingShelfEnabled: preferences.workingShelfEnabled }
      : {}),
    ...(preferences.threadListSettledShelfExpanded !== undefined
      ? { threadListSettledShelfExpanded: preferences.threadListSettledShelfExpanded }
      : {}),
    ...(preferences.threadListSnoozedShelfExpanded !== undefined
      ? { threadListSnoozedShelfExpanded: preferences.threadListSnoozedShelfExpanded }
      : {}),
    ...(preferences.threadListWorkingShelfExpanded !== undefined
      ? { threadListWorkingShelfExpanded: preferences.threadListWorkingShelfExpanded }
      : {}),
    ...(preferences.projectGroupingEnabled !== undefined
      ? { projectGroupingEnabled: preferences.projectGroupingEnabled }
      : {}),
    ...(preferences.projectGroupingMode !== undefined
      ? { projectGroupingMode: preferences.projectGroupingMode }
      : {}),
    ...(preferences.collapsedProjectGroups !== undefined
      ? { collapsedProjectGroups: preferences.collapsedProjectGroups }
      : {}),
  };
  const themeIds = {
    ...(preferences.lightThemeId !== undefined ? { light: preferences.lightThemeId } : {}),
    ...(preferences.darkThemeId !== undefined ? { dark: preferences.darkThemeId } : {}),
  };
  return {
    ...(preferences.themeMode !== undefined ? { themeMode: preferences.themeMode } : {}),
    ...(preferences.themeId !== undefined ? { themeId: preferences.themeId } : {}),
    ...(preferences.lightThemeId !== undefined ? { lightThemeId: preferences.lightThemeId } : {}),
    ...(preferences.darkThemeId !== undefined ? { darkThemeId: preferences.darkThemeId } : {}),
    ...(Object.keys(themeIds).length > 0 ? { themeIds } : {}),
    ...(preferences.customThemes !== undefined
      ? {
          customThemes: preferences.customThemes.filter((theme) => {
            const id = customMobileThemeId(theme);
            return (
              id === preferences.themeId ||
              id === preferences.lightThemeId ||
              id === preferences.darkThemeId
            );
          }),
        }
      : {}),
    ...(preferences.fontId !== undefined ? { fontId: preferences.fontId } : {}),
    ...(preferences.monoFontId !== undefined ? { monoFontId: preferences.monoFontId } : {}),
    ...(preferences.baseFontSize !== undefined ? { baseFontSize: preferences.baseFontSize } : {}),
    ...(preferences.language !== undefined ? { language: preferences.language } : {}),
    ...(Object.keys(shelfPreferences).length > 0 ? { shelfPreferences } : {}),
    ...(preferences.threadRowLayout !== undefined
      ? { threadRowLayout: preferences.threadRowLayout }
      : {}),
    ...(preferences.workspaceSelections !== undefined
      ? { workspaceSelections: preferences.workspaceSelections }
      : {}),
  };
}

/**
 * Reads the Frame-0 appearance, language, shelf, and workspace preferences synchronously from
 * the cached boot snapshot, without waiting for the Effect runtime.
 */
export function readInitialPreferencesSync(): Preferences | null {
  const snapshotPrefs = readBootSnapshotSync()?.preferences;
  if (!snapshotPrefs) return null;
  const shelf = snapshotPrefs.shelfPreferences;
  return sanitizePreferences({
    ...(snapshotPrefs.themeMode !== undefined ? { themeMode: snapshotPrefs.themeMode } : {}),
    ...(snapshotPrefs.themeId !== undefined ? { themeId: snapshotPrefs.themeId } : {}),
    ...(snapshotPrefs.lightThemeId !== undefined
      ? { lightThemeId: snapshotPrefs.lightThemeId }
      : snapshotPrefs.themeIds?.light !== undefined
        ? { lightThemeId: snapshotPrefs.themeIds.light }
        : {}),
    ...(snapshotPrefs.darkThemeId !== undefined
      ? { darkThemeId: snapshotPrefs.darkThemeId }
      : snapshotPrefs.themeIds?.dark !== undefined
        ? { darkThemeId: snapshotPrefs.themeIds.dark }
        : {}),
    ...(snapshotPrefs.customThemes !== undefined
      ? { customThemes: snapshotPrefs.customThemes }
      : {}),
    ...(snapshotPrefs.fontId !== undefined ? { fontId: snapshotPrefs.fontId } : {}),
    ...(snapshotPrefs.monoFontId !== undefined ? { monoFontId: snapshotPrefs.monoFontId } : {}),
    ...(snapshotPrefs.baseFontSize !== undefined
      ? { baseFontSize: snapshotPrefs.baseFontSize }
      : {}),
    ...(snapshotPrefs.language !== undefined ? { language: snapshotPrefs.language } : {}),
    ...(shelf?.workingShelfEnabled !== undefined
      ? { workingShelfEnabled: shelf.workingShelfEnabled }
      : {}),
    ...(shelf?.threadListSettledShelfExpanded !== undefined
      ? { threadListSettledShelfExpanded: shelf.threadListSettledShelfExpanded }
      : {}),
    ...(shelf?.threadListSnoozedShelfExpanded !== undefined
      ? { threadListSnoozedShelfExpanded: shelf.threadListSnoozedShelfExpanded }
      : {}),
    ...(shelf?.threadListWorkingShelfExpanded !== undefined
      ? { threadListWorkingShelfExpanded: shelf.threadListWorkingShelfExpanded }
      : {}),
    ...(shelf?.projectGroupingEnabled !== undefined
      ? { projectGroupingEnabled: shelf.projectGroupingEnabled }
      : {}),
    ...(shelf?.projectGroupingMode !== undefined
      ? { projectGroupingMode: shelf.projectGroupingMode as SidebarProjectGroupingMode }
      : {}),
    ...(shelf?.collapsedProjectGroups !== undefined
      ? { collapsedProjectGroups: shelf.collapsedProjectGroups }
      : {}),
    ...(snapshotPrefs.threadRowLayout !== undefined
      ? { threadRowLayout: snapshotPrefs.threadRowLayout }
      : {}),
    ...(snapshotPrefs.workspaceSelections !== undefined
      ? { workspaceSelections: snapshotPrefs.workspaceSelections }
      : {}),
  });
}

export const make = Effect.fn("MobilePreferencesStore.make")(function* () {
  const database = yield* MobileDatabase.MobileDatabase;
  const secureStorage = yield* MobileSecureStorage.MobileSecureStorage;
  const lock = yield* Semaphore.make(1);
  const lastUpdatedAt = yield* Ref.make(0);
  // Only populated after an authoritative SQLite read or save; degraded fallback reads stay
  // uncached so a later savePatch re-queries SQLite instead of clobbering saved preferences.
  const cached = yield* Ref.make(Option.none<Preferences>());
  let fallbackKnownAbsent = false;
  let checkFallbackOnRead = false;
  let instanceCacheEpoch = cacheResetEpoch;

  const syncCacheReset = Effect.gen(function* () {
    if (instanceCacheEpoch === cacheResetEpoch) return;
    instanceCacheEpoch = cacheResetEpoch;
    fallbackKnownAbsent = false;
    checkFallbackOnRead = false;
    yield* Ref.set(cached, Option.none());
    yield* Ref.set(lastUpdatedAt, 0);
  });

  const parsePayload = (raw: string | null): Preferences | null => {
    if (raw === null || !raw.trim()) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (cause) {
      console.warn(
        "[mobile-storage] ignored invalid JSON",
        new MobileStorageDecodeError({ key: PREFERENCES_KEY, cause }),
      );
      return null;
    }
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Preferences)
      : null;
  };

  const parseFallback = (raw: string | null): PreferencesFallback | null => {
    if (raw === null || !raw.trim()) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (cause) {
      console.warn(
        "[mobile-storage] ignored invalid JSON",
        new MobileStorageDecodeError({ key: PREFERENCES_FALLBACK_KEY, cause }),
      );
      return null;
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("payload" in parsed) ||
      typeof parsed.payload !== "string" ||
      !("updatedAt" in parsed) ||
      typeof parsed.updatedAt !== "number"
    ) {
      return null;
    }
    const preferences = parsePayload(parsed.payload);
    return preferences === null
      ? null
      : { payload: parsed.payload, updatedAt: parsed.updatedAt, preferences };
  };

  const encode = Effect.fn("MobilePreferencesStore.encode")(function* (
    key: string,
    value: unknown,
  ) {
    return yield* encodeJson(value).pipe(
      Effect.mapError((cause) => new MobileStorageEncodeError({ key, cause })),
    );
  });

  const nextUpdatedAt = Ref.modify(lastUpdatedAt, (last) => {
    const next = Math.max(Date.now(), last + 1);
    return [next, next] as const;
  });

  const saveJson = Effect.fn("MobilePreferencesStore.saveJson")(function* (
    payload: string,
    updatedAt?: number,
    fallbackAbsent = false,
  ) {
    const timestamp = updatedAt ?? (yield* nextUpdatedAt);
    yield* Ref.update(lastUpdatedAt, (last) => Math.max(last, timestamp));
    const databaseResult = yield* Effect.result(database.savePreferencesJson(payload, timestamp));
    if (databaseResult._tag === "Failure") {
      yield* Effect.logWarning("Database unavailable; saving preferences to secure storage.").pipe(
        Effect.annotateLogs({ cause: databaseResult.failure }),
      );
      const fallback = yield* encode(PREFERENCES_FALLBACK_KEY, { payload, updatedAt: timestamp });
      yield* secureStorage.setItem(PREFERENCES_FALLBACK_KEY, fallback);
      fallbackKnownAbsent = false;
      checkFallbackOnRead = true;
      return false;
    }
    if (fallbackAbsent) return true;
    const removed = yield* Effect.result(secureStorage.removeItem(PREFERENCES_FALLBACK_KEY));
    if (removed._tag === "Failure") {
      yield* Effect.logWarning("Could not remove the mobile preferences fallback.").pipe(
        Effect.annotateLogs({ error: removed.failure }),
      );
    } else {
      fallbackKnownAbsent = true;
      checkFallbackOnRead = false;
    }
    return true;
  });

  const readUnlocked = Effect.gen(function* () {
    const databaseResult = yield* Effect.result(database.loadPreferencesJson);
    const databaseAvailable = databaseResult._tag === "Success";
    const storedJson = databaseAvailable
      ? databaseResult.success
      : Option.none<MobileDatabase.StoredPreferencesJson>();
    if (databaseResult._tag === "Failure") {
      yield* Effect.logWarning("Database unavailable; loading fallback preferences.").pipe(
        Effect.annotateLogs({ cause: databaseResult.failure }),
      );
    }

    const storedPreferences = Option.isSome(storedJson)
      ? parsePayload(storedJson.value.payload)
      : null;

    // Happy path: SQLite returned valid preferences, so skip the synchronous Keychain fallback
    // lookup to avoid paying a Keychain IPC round-trip on every cold launch.
    if (
      !checkFallbackOnRead &&
      databaseAvailable &&
      storedPreferences !== null &&
      Option.isSome(storedJson)
    ) {
      yield* Ref.update(lastUpdatedAt, (last) => Math.max(last, storedJson.value.updatedAt));
      const sanitized = sanitizePreferences(storedPreferences);
      return { preferences: sanitized, authoritative: true } as const;
    }

    const fallbackResult = yield* Effect.result(secureStorage.getItem(PREFERENCES_FALLBACK_KEY));
    let fallbackJson: string | null = null;
    if (fallbackResult._tag === "Success") {
      fallbackJson = fallbackResult.success;
    } else if (Option.isNone(storedJson)) {
      return yield* fallbackResult.failure;
    } else {
      yield* Effect.logWarning("Could not inspect the mobile preferences fallback.").pipe(
        Effect.annotateLogs({ error: fallbackResult.failure }),
      );
    }

    const fallback = parseFallback(fallbackJson);
    const fallbackIsNewer =
      fallback !== null &&
      (storedPreferences === null ||
        (Option.isSome(storedJson) && fallback.updatedAt > storedJson.value.updatedAt));

    let parsed: Preferences | null = null;
    if (fallbackIsNewer) {
      parsed = fallback.preferences;
      yield* Ref.update(lastUpdatedAt, (last) => Math.max(last, fallback.updatedAt));
      if (databaseAvailable) yield* saveJson(fallback.payload, fallback.updatedAt);
    } else if (storedPreferences !== null && Option.isSome(storedJson)) {
      parsed = storedPreferences;
      yield* Ref.update(lastUpdatedAt, (last) => Math.max(last, storedJson.value.updatedAt));
      if (fallbackJson !== null) {
        yield* secureStorage
          .removeItem(PREFERENCES_FALLBACK_KEY)
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning("Could not remove a stale mobile preferences fallback.").pipe(
                Effect.annotateLogs({ error }),
              ),
            ),
          );
      }
    }

    let legacyAbsent = false;
    if (parsed === null) {
      const legacyJson = yield* secureStorage.getItem(PREFERENCES_KEY);
      legacyAbsent = legacyJson === null;
      const legacyPreferences = parsePayload(legacyJson);
      parsed = legacyPreferences;
      if (legacyJson !== null && legacyPreferences !== null && databaseAvailable) {
        yield* saveJson(legacyJson);
        yield* secureStorage
          .removeItem(PREFERENCES_KEY)
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning("Could not remove migrated mobile preferences.").pipe(
                Effect.annotateLogs({ error }),
              ),
            ),
          );
      }
    }

    const preferences = parsed === null ? {} : sanitizePreferences(parsed);
    const fallbackAbsent = fallbackResult._tag === "Success" && fallbackJson === null;
    if (fallbackAbsent) {
      fallbackKnownAbsent = true;
      checkFallbackOnRead = false;
    }
    const freshInstall = databaseAvailable && Option.isNone(storedJson) && legacyAbsent;
    const authoritative =
      databaseAvailable && (freshInstall || (parsed !== null && !checkFallbackOnRead));
    return { preferences, authoritative } as const;
  });

  const loadCached = Effect.gen(function* () {
    yield* syncCacheReset;
    const current = yield* Ref.get(cached);
    if (Option.isSome(current)) {
      return { preferences: current.value, authoritative: true } as const;
    }
    const loaded = yield* readUnlocked;
    if (loaded.authoritative) {
      yield* Ref.set(cached, Option.some(loaded.preferences));
      updateBootSnapshot({ preferences: extractBootSnapshotPreferences(loaded.preferences) });
    }
    return loaded;
  });

  const load = lock
    .withPermits(1)(loadCached.pipe(Effect.map((loaded) => loaded.preferences)))
    .pipe(Effect.mapError((cause) => new MobilePreferencesLoadError({ cause })));

  // Post-splash reconciliation checks Keychain once for newer preferences written during a
  // previous transient SQLite outage, keeping cold-launch SQLite reads free of Keychain IPC.
  const reconcileFallback = lock
    .withPermits(1)(
      Effect.gen(function* () {
        yield* syncCacheReset;
        const fallbackResult = yield* Effect.result(
          secureStorage.getItem(PREFERENCES_FALLBACK_KEY),
        );
        if (fallbackResult._tag === "Failure") {
          yield* Effect.logWarning("Could not inspect the mobile preferences fallback.").pipe(
            Effect.annotateLogs({ error: fallbackResult.failure }),
          );
          return Option.none<Preferences>();
        }
        const fallbackJson = fallbackResult.success;
        if (fallbackJson === null) {
          return Option.none<Preferences>();
        }

        const databaseResult = yield* Effect.result(database.loadPreferencesJson);
        if (databaseResult._tag === "Failure") {
          return Option.none<Preferences>();
        }
        const storedJson = databaseResult.success;
        const storedPreferences = Option.isSome(storedJson)
          ? parsePayload(storedJson.value.payload)
          : null;
        const fallback = parseFallback(fallbackJson);
        const fallbackIsNewer =
          fallback !== null &&
          (storedPreferences === null ||
            (Option.isSome(storedJson) && fallback.updatedAt > storedJson.value.updatedAt));

        if (fallbackIsNewer) {
          yield* Ref.update(lastUpdatedAt, (last) => Math.max(last, fallback.updatedAt));
          const saved = yield* saveJson(fallback.payload, fallback.updatedAt);
          const sanitized = sanitizePreferences(fallback.preferences);
          if (saved) {
            yield* Ref.set(cached, Option.some(sanitized));
            updateBootSnapshot({ preferences: extractBootSnapshotPreferences(sanitized) });
          }
          return Option.some(sanitized);
        }

        yield* secureStorage
          .removeItem(PREFERENCES_FALLBACK_KEY)
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning("Could not remove a stale mobile preferences fallback.").pipe(
                Effect.annotateLogs({ error }),
              ),
            ),
          );
        return Option.none<Preferences>();
      }),
    )
    .pipe(Effect.mapError((cause) => new MobilePreferencesLoadError({ cause })));

  const update = Effect.fn("MobilePreferencesStore.update")(
    (transform: (current: Preferences) => Partial<Preferences>, onlyIfClean = false) =>
      lock
        .withPermits(1)(
          Effect.gen(function* () {
            const loaded = yield* loadCached;
            if (onlyIfClean && !loaded.authoritative) return loaded.preferences;
            const patch = yield* Effect.try({
              try: () => transform(loaded.preferences),
              catch: (cause) => new MobilePreferencesSaveError({ cause }),
            });
            const next: Preferences = { ...loaded.preferences, ...patch };
            const payload = yield* encode(PREFERENCES_KEY, next);
            yield* Ref.set(cached, Option.none());
            const savedToDatabase = yield* saveJson(payload, undefined, fallbackKnownAbsent);
            if (savedToDatabase && loaded.authoritative) {
              const stored = parsePayload(payload);
              const sanitized = stored === null ? next : sanitizePreferences(stored);
              yield* Ref.set(cached, Option.some(sanitized));
              updateBootSnapshot({ preferences: extractBootSnapshotPreferences(sanitized) });
            }
            return next;
          }),
        )
        .pipe(
          Effect.mapError((cause) =>
            isMobilePreferencesSaveError(cause) ? cause : new MobilePreferencesSaveError({ cause }),
          ),
        ),
  );

  return MobilePreferencesStore.of({
    load,
    reconcileFallback,
    update,
    saveNoticed: Effect.fn("MobilePreferencesStore.saveNoticed")((patch) =>
      update(() => patch, true).pipe(Effect.asVoid),
    ),
    savePatch: Effect.fn("MobilePreferencesStore.savePatch")((patch) => update(() => patch)),
  });
});

export const layer = Layer.effect(MobilePreferencesStore, make());
