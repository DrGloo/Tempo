import type { ScopedProjectRef } from "@drgloo/contracts/environment";
import { resolveNewThreadDefaults } from "@drgloo/shared/projectSettings";

import { type DraftId, useComposerDraftStore } from "../composerDraftStore";
import { resolveProjectDefaultProviderModelSelection } from "../providerInstances";
import { readProject } from "../state/entities";
import { readEnvironment, readEnvironmentProviders } from "../state/environments";
import { hasExplicitComposerModelSelection } from "./chatThreadActions";

/**
 * Gives a draft that moved project or machine the model a new thread there would start with.
 * Its Auto or manual pick moves with it.
 */
export function seedDraftModelSelection(draftId: DraftId, projectRef: ScopedProjectRef): void {
  const store = useComposerDraftStore.getState();
  if (hasExplicitComposerModelSelection(store.getComposerDraft(draftId))) return;
  store.applyStickyState(draftId);
  const project = readProject(projectRef);
  const serverConfig = readEnvironment(projectRef.environmentId)?.serverConfig;
  const settings = serverConfig?.settings;
  const providers = readEnvironmentProviders(projectRef.environmentId) ?? [];
  if (!settings) {
    const selection = project?.defaultModelSelection ?? null;
    if (selection) store.setModelSelection(draftId, selection, { replaceOptions: true });
    return;
  }
  const defaults = resolveNewThreadDefaults({
    settings,
    projectId: projectRef.projectId,
    project,
    providers,
    now: Date.now(),
    autoMode: serverConfig.autoMode === true,
    unconfiguredSelection:
      useComposerDraftStore.getState().stickyActiveProvider !== null
        ? null
        : resolveProjectDefaultProviderModelSelection(providers, settings, projectRef.projectId),
  });
  if (defaults.selection) {
    store.setModelSelection(draftId, defaults.selection, { replaceOptions: true });
  }
}
