import { type ModelRouting } from "@drgloo/contracts/autoRouting";
import { type RoutingDecision } from "@drgloo/contracts/autoRouting";
import { AUTO_MODEL_ROUTING } from "@drgloo/client-runtime/auto-mode";
import { isAutoModelRouting } from "@drgloo/client-runtime/auto-mode";
import { previewAutoLeadRoute } from "@drgloo/client-runtime/auto-mode";
import { isAtomCommandInterrupted } from "@drgloo/client-runtime/state/runtime";
import { squashAtomCommandFailure } from "@drgloo/client-runtime/state/runtime";
import { thrownErrorMessage } from "@drgloo/client-runtime/errors";
import { msg } from "gt-react";
import { useEnvironmentScope } from "../../state/session";
import type { EnvironmentThreadShell } from "@drgloo/client-runtime/state/shell";
import type { EnvironmentId, ThreadId } from "@drgloo/contracts/baseSchemas";
import type { ModelSelection } from "@drgloo/contracts/modelSelection";
import { ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { RuntimeMode } from "@drgloo/contracts/providerPolicy";
import type { ServerProvider } from "@drgloo/contracts/server";
import type { UnifiedSettings } from "@drgloo/contracts/settings";
import { createModelSelection, normalizeSelectionOptions } from "@drgloo/shared/model";
import { useMessages } from "gt-react";
import type { Dispatch } from "react";
import type { ComposerThreadTarget, DraftSessionState } from "../../composerDraftStore";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useApplyThreadModelPick } from "./useApplyThreadModelPick";
import { AuthOrchestrationOperateScope } from "@drgloo/contracts/auth";
import type { deriveThreadStructureRuntime } from "@drgloo/client-runtime/state/thread-execution";
import { type SetStateAction } from "react";
import { useNavigate } from "@tanstack/react-router";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { m } from "~/i18n/messages";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { resolveComposerModelRouting } from "./composerAutoMode";
import { resolveAppModelSelectionForInstance } from "../../modelSelection";
import {
  draftModelSelectionApplies,
  resolveNewDraftStartFromOrigin,
  threadHasStarted,
} from "../../lib/chatThreadActions";
import {
  composerTargetKey,
  type DraftThreadEnvMode,
  isSameModel,
  useComposerDraftStore,
} from "../../composerDraftStore";
import { cancelHeldComposerSend } from "./preparingComposerImages";
import { DEFAULT_INTERACTION_MODE } from "../../types";
import {
  getStartedThreadModelChangeBlockReason,
  deriveLockedProvider,
  makeModelDisabledReason,
} from "../ChatView.logic";
interface ComposerSelectionInput {
  readonly environmentId: EnvironmentId;
  readonly composerDraftTarget: ComposerThreadTarget;
  readonly draftThread: DraftSessionState | null;
  readonly activeThread: EnvironmentThreadShell | undefined;
  readonly activeRuntime: ReturnType<typeof deriveThreadStructureRuntime>;
  readonly activeProjectSettings: {
    readonly settings: {
      readonly newWorktreesStartFromOrigin: boolean;
      readonly defaultModelRouting: ModelRouting | null;
    };
  };
  readonly settings: UnifiedSettings;
  readonly providerStatuses: ReadonlyArray<ServerProvider>;
  readonly lockedProvider: ReturnType<typeof deriveLockedProvider>;
  readonly supportsProviderSwitchingViaHandoff: boolean;
  readonly multipleModelSelections: ReadonlyArray<ModelSelection> | null;
  readonly runtimeMode: RuntimeMode;
  readonly isLocalDraftThread: boolean;
  /** `ServerConfig.autoMode`, or null before the environment's config has loaded. */
  readonly autoModeSupported: boolean | null;
  /** The thread's latest run is an Auto dispatch the router blocked, so it is still unresolved. */
  readonly autoRoutingBlocked: boolean;
  readonly routingDecision?: RoutingDecision | undefined;
  /** A model picked in the composer that the thread has not taken yet. */
  readonly composerModelPick: ModelSelection | null;
  readonly canOverrideServerThreadEnvMode: boolean;
  readonly setPendingServerThreadEnvModeEntry: Dispatch<
    SetStateAction<{ readonly threadId: ThreadId; readonly mode: DraftThreadEnvMode } | null>
  >;
  readonly setPendingServerThreadStartFromOriginByThreadId: Dispatch<
    SetStateAction<Record<string, boolean>>
  >;
  readonly scheduleComposerFocus: () => void;
}

export function rememberedModelOptions(instanceId: ProviderInstanceId, model: string) {
  return useComposerDraftStore.getState().stickyOptionsByModelByProvider[instanceId]?.[model];
}

/**
 * The composer's choices for the next turn: provider and model, runtime mode,
 * and where a new thread runs (local or a new worktree, from the remote's tip or not).
 */
export function useComposerSelection(input: ComposerSelectionInput) {
  const {
    environmentId,
    composerDraftTarget,
    draftThread,
    activeThread,
    activeRuntime,
    activeProjectSettings,
    settings,
    providerStatuses,
    lockedProvider,
    supportsProviderSwitchingViaHandoff,
    multipleModelSelections,
    runtimeMode,
    isLocalDraftThread,
    autoModeSupported,
    autoRoutingBlocked,
    composerModelPick,
    canOverrideServerThreadEnvMode,
    setPendingServerThreadEnvModeEntry,
    setPendingServerThreadStartFromOriginByThreadId,
    scheduleComposerFocus,
  } = input;
  const messages = useMessages();
  const navigate = useNavigate();
  const setStickyComposerModelSelection = useComposerDraftStore(
    (store) => store.setStickyModelSelection,
  );
  const setComposerDraftModelSelection = useComposerDraftStore((store) => store.setModelSelection);
  const setComposerDraftRuntimeMode = useComposerDraftStore((store) => store.setRuntimeMode);
  const setDraftThreadContext = useComposerDraftStore((store) => store.setDraftThreadContext);
  const clearComposerDraftModelSelection = useComposerDraftStore(
    (store) => store.clearModelSelection,
  );
  const applyThreadModelPick = useApplyThreadModelPick();
  const setStickyModelRouting = useComposerDraftStore((store) => store.setStickyModelRouting);
  const setThreadModelRouting = useOrchestrationCommand(threadEnvironment.setModelRouting, {
    label: "change model routing",
  });
  const setThreadRuntimeMode = useOrchestrationCommand(threadEnvironment.setRuntimeMode, {
    label: "change permission mode",
  });
  // Routing travels through dispatchCommand, which needs the same scope as a model pick.
  const canChangeModel = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);

  const threadModel = activeThread?.modelSelection;
  const threadHasUntakenModelPick =
    !isLocalDraftThread &&
    composerModelPick !== null &&
    threadModel !== undefined &&
    (composerModelPick.instanceId !== threadModel.instanceId ||
      composerModelPick.model !== threadModel.model);
  const modelRouting = resolveComposerModelRouting({
    isLocalDraftThread,
    autoModeSupported: autoModeSupported !== false,
    draftThread,
    threadModelRouting: activeThread?.modelRouting,
    projectDefaultModelRouting: activeProjectSettings.settings.defaultModelRouting,
    multipleModelsSelected: multipleModelSelections !== null,
    pendingModelPick: threadHasUntakenModelPick,
  });
  const inAuto = isAutoModelRouting(modelRouting);
  // Show the last actual pick until the server resolves the next turn.
  const autoResolved =
    activeThread !== undefined && threadHasStarted(activeThread) && !autoRoutingBlocked;
  const providersLoading = providerStatuses.length === 0;
  const previewAutoModel = () => {
    if (autoResolved || autoModeSupported === false || providersLoading) return null;
    const preview = previewAutoLeadRoute({
      providers: providerStatuses,
      settings,
      projectId: activeThread?.projectId ?? draftThread?.projectId ?? null,
      routing: modelRouting,
      runtimeMode,
      interactionMode: DEFAULT_INTERACTION_MODE,
    });
    return preview.status === "selected"
      ? { instanceId: preview.selection.instanceId, model: preview.selection.model }
      : null;
  };
  const routedThreadModel =
    autoResolved && activeThread
      ? {
          instanceId: activeThread.modelSelection.instanceId,
          model: activeThread.modelSelection.model,
        }
      : null;
  // A manual thread previews only when its open picker shows the Auto row.
  const autoModel = routedThreadModel ?? (inAuto ? previewAutoModel() : null);

  const applyModelRouting = (next: ModelRouting | null) => {
    if (isLocalDraftThread) {
      setDraftThreadContext(composerDraftTarget, { modelRouting: next });
      return;
    }
    if (!activeThread) return;
    void setThreadModelRouting({
      environmentId,
      input: { threadId: activeThread.id, modelRouting: next },
    }).then((result) => {
      if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Could not change Auto")),
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? m(msg("Try again.")),
        }),
      );
    });
  };
  const selectAuto = () => {
    if (!canChangeModel) return;
    cancelHeldComposerSend(composerTargetKey(composerDraftTarget));
    // A model pick still waiting for a send would take the thread out of Auto again.
    clearComposerDraftModelSelection(composerDraftTarget);
    if (!inAuto) applyModelRouting(AUTO_MODEL_ROUTING);
    setStickyModelRouting(AUTO_MODEL_ROUTING);
    scheduleComposerFocus();
  };
  const selectAutoStable = useStableCallback(selectAuto);
  // Auto belongs to leads: a delegated child runs exactly the model chosen for it.
  const autoOffered =
    activeThread?.lineage.relationshipToParent !== "subagent" &&
    activeThread?.delegatedFrom == null &&
    (autoModeSupported === true || (autoModeSupported === null && inAuto));
  const modelPickerAuto = autoOffered
    ? {
        selected: inAuto,
        decision: autoResolved ? input.routingDecision : undefined,
        resolved: autoResolved,
        loading: providersLoading && !autoResolved,
        model: autoModel,
        ...(inAuto || autoResolved ? {} : { preview: previewAutoModel }),
        disabledReason: canChangeModel
          ? null
          : m(msg("You do not have permission to change the model")),
        onSelect: selectAutoStable,
      }
    : undefined;

  // The picker shows a started thread's own mode, so the change goes to the thread at once:
  // a turn started from MCP, another client or a schedule runs under what the picker shows.
  const applyThreadRuntimeMode = (threadId: ThreadId, mode: RuntimeMode) => {
    void setThreadRuntimeMode({
      environmentId,
      input: { threadId, runtimeMode: mode },
    }).then((result) => {
      if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Could not change the permission mode")),
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? m(msg("Try again.")),
        }),
      );
    });
  };
  const handleRuntimeModeChange = (mode: RuntimeMode) => {
    if (mode === runtimeMode) return;
    cancelHeldComposerSend(composerTargetKey(composerDraftTarget));
    if (!isLocalDraftThread && activeThread) {
      applyThreadRuntimeMode(activeThread.id, mode);
    } else {
      setComposerDraftRuntimeMode(composerDraftTarget, mode);
    }
    if (isLocalDraftThread) {
      setDraftThreadContext(composerDraftTarget, { runtimeMode: mode });
    }
    scheduleComposerFocus();
  };
  const handleRuntimeModeChangeStable = useStableCallback(handleRuntimeModeChange);

  const openProviderSetup = (instanceId: ProviderInstanceId) => {
    void navigate({
      to: "/settings/providers",
      search: { environmentId, instanceId },
    });
  };
  const openProviderSetupStable = useStableCallback(openProviderSetup);

  // Keyed on the fields it reads: the thread and runtime objects change with
  // every streamed event, and a new function re-renders the whole model picker.
  const hasStartedSession = activeRuntime !== null;
  const runtimeProviderInstanceId = activeRuntime?.providerInstanceId ?? null;
  const currentModelSelection = activeThread?.modelSelection ?? null;
  const getModelDisabledReason = makeModelDisabledReason(
    currentModelSelection
      ? {
          hasStartedSession,
          supportsProviderSwitchingViaHandoff,
          currentModelSelection,
          currentProviderInstanceId: runtimeProviderInstanceId,
        }
      : null,
    messages,
  );

  const onProviderModelSelect = (
    instanceId: ProviderInstanceId,
    model: string,
    options?: { focusComposer?: boolean },
  ) => {
    if (!activeThread) return;
    cancelHeldComposerSend(composerTargetKey(composerDraftTarget));
    const entry = providerStatuses.find((snapshot) => snapshot.instanceId === instanceId);
    const resolvedDriverKind = entry?.driver ?? null;
    if (
      !supportsProviderSwitchingViaHandoff &&
      lockedProvider !== null &&
      resolvedDriverKind !== null &&
      resolvedDriverKind !== lockedProvider
    ) {
      if (options?.focusComposer !== false) scheduleComposerFocus();
      return;
    }
    if (
      !supportsProviderSwitchingViaHandoff &&
      lockedProvider !== null &&
      activeRuntime?.providerInstanceId
    ) {
      const currentEntry = providerStatuses.find(
        (snapshot) => snapshot.instanceId === activeRuntime.providerInstanceId,
      );
      if (
        currentEntry?.continuation?.groupKey &&
        entry?.continuation?.groupKey &&
        currentEntry.continuation.groupKey !== entry.continuation.groupKey
      ) {
        if (options?.focusComposer !== false) scheduleComposerFocus();
        return;
      }
    }
    // The picker lists an unavailable or hidden model only as the active selection, so re-picking keeps it.
    const resolvedModel = resolveAppModelSelectionForInstance(
      instanceId,
      settings,
      providerStatuses,
      model,
      {
        preserveUnavailableSelection: true,
        preserveHiddenSelection:
          threadHasStarted(activeThread) &&
          activeThread.modelSelection.instanceId === instanceId &&
          activeThread.modelSelection.model === model,
      },
    );
    const storedDraft = useComposerDraftStore.getState().getComposerDraft(composerDraftTarget);
    const draft = draftModelSelectionApplies(storedDraft, threadHasStarted(activeThread))
      ? storedDraft
      : null;
    const shownInstanceId =
      draft?.activeProvider ??
      activeRuntime?.providerInstanceId ??
      activeThread.modelSelection.instanceId;
    const shownSelection =
      draft?.modelSelectionByProvider[shownInstanceId] ?? activeThread.modelSelection;
    if (
      !resolvedModel ||
      (instanceId === shownInstanceId &&
        shownSelection.instanceId === instanceId &&
        shownSelection.model === resolvedModel)
    ) {
      if (resolvedModel && (isLocalDraftThread || inAuto)) applyModelRouting(null);
      if (resolvedModel && inAuto) {
        // The thread already runs on this model, so only the flag changes.
        setStickyModelRouting(null);
        if (options?.focusComposer !== false) scheduleComposerFocus();
        return;
      }
      // Re-picking the shown model keeps its options and saves it again if that save failed.
      if (resolvedModel && !isLocalDraftThread) applyThreadModelPick(composerDraftTarget);
      if (options?.focusComposer !== false) scheduleComposerFocus();
      return;
    }
    const rememberedOptions = rememberedModelOptions(instanceId, resolvedModel);
    const threadSelection = activeThread.modelSelection;
    // This pick replaces the stored options, so the thread's own model carries them over.
    const pickOptions =
      rememberedOptions !== undefined && rememberedOptions.length > 0
        ? rememberedOptions
        : threadSelection.instanceId === instanceId &&
            entry !== undefined &&
            isSameModel(
              { providers: providerStatuses, selectedProvider: entry.driver, settings },
              threadSelection,
              { instanceId, model: resolvedModel },
            )
          ? threadSelection.options
          : undefined;
    const nextModelSelection = normalizeSelectionOptions(
      createModelSelection(instanceId, resolvedModel, pickOptions),
      entry?.driver,
      entry?.models.find((candidate) => candidate.slug === resolvedModel)?.capabilities,
      shownSelection,
    );
    const modelChangeBlockReason = getStartedThreadModelChangeBlockReason(
      {
        hasStartedSession: activeRuntime !== null,
        supportsProviderSwitchingViaHandoff,
        currentModelSelection: activeThread.modelSelection,
        currentProviderInstanceId: activeRuntime?.providerInstanceId ?? null,
        nextModelSelection,
      },
      messages,
    );
    if (modelChangeBlockReason) {
      toastManager.add({
        type: "warning",
        title: modelChangeBlockReason.title,
        description: modelChangeBlockReason.description,
      });
      if (options?.focusComposer !== false) scheduleComposerFocus();
      return;
    }
    // On a thread, the server leaves Auto when the model changes, so the pick is one command.
    // A draft records the manual pick, so a project whose default is Auto does not take it over.
    if (isLocalDraftThread) applyModelRouting(null);
    setComposerDraftModelSelection(composerDraftTarget, nextModelSelection, {
      explicit: true,
      replaceOptions: true,
    });
    setStickyComposerModelSelection(nextModelSelection);
    setStickyModelRouting(null);
    if (!isLocalDraftThread) applyThreadModelPick(composerDraftTarget);
    if (options?.focusComposer !== false) scheduleComposerFocus();
  };
  const onProviderModelSelectStable = useStableCallback(onProviderModelSelect);
  const onEnvModeChange = (mode: DraftThreadEnvMode) => {
    if (multipleModelSelections !== null) return;
    cancelHeldComposerSend(composerTargetKey(composerDraftTarget));
    if (canOverrideServerThreadEnvMode) {
      if (activeThread) setPendingServerThreadEnvModeEntry({ threadId: activeThread.id, mode });
      scheduleComposerFocus();
      return;
    }
    if (isLocalDraftThread) {
      setDraftThreadContext(composerDraftTarget, {
        envMode: mode,
        workspaceExplicit: true,
        startFromOrigin: resolveNewDraftStartFromOrigin({
          envMode: mode,
          newWorktreesStartFromOrigin: activeProjectSettings.settings.newWorktreesStartFromOrigin,
        }),
        ...(mode === "worktree" && draftThread?.worktreePath ? { worktreePath: null } : {}),
      });
    }
    scheduleComposerFocus();
  };
  const onEnvModeChangeStable = useStableCallback(onEnvModeChange);

  // Reads only the id: the shell changes on every streamed event, and a new handler
  // re-renders the branch toolbar and thread details panel with it.
  const activeThreadId = activeThread?.id;
  const onStartFromOriginChange = (nextStartFromOrigin: boolean) => {
    cancelHeldComposerSend(composerTargetKey(composerDraftTarget));
    if (canOverrideServerThreadEnvMode && activeThreadId !== undefined) {
      setPendingServerThreadStartFromOriginByThreadId((current) =>
        current[activeThreadId] === nextStartFromOrigin
          ? current
          : { ...current, [activeThreadId]: nextStartFromOrigin },
      );
      return;
    }
    if (isLocalDraftThread) {
      setDraftThreadContext(composerDraftTarget, {
        startFromOrigin: nextStartFromOrigin,
        workspaceExplicit: true,
      });
    }
  };
  return {
    autoModelRouting: inAuto ? modelRouting : null,
    getModelDisabledReason,
    modelPickerAuto,
    handleRuntimeModeChangeStable,
    onEnvModeChangeStable,
    onProviderModelSelectStable,
    onStartFromOriginChange,
    openProviderSetupStable,
  };
}
