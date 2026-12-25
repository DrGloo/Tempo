import { type ModelTier } from "@drgloo/contracts/autoRouting";
import { ProviderDriverKind } from "@drgloo/contracts/providerInstance";
import { type ServerProvider, type ServerProviderModel } from "@drgloo/contracts/server";

import type { ModelManifestData } from "./ModelManifest.ts";

const OPENCODE_DRIVER = ProviderDriverKind.make("opencode");

export type ManifestTierIndex = ReadonlyMap<string, ModelTier>;

const indexes = new WeakMap<ModelManifestData, ManifestTierIndex>();

/**
 * Every declared tier in the manifest, keyed by exact slug and exact alias. An id that two
 * providers rate differently is left out: it is unknown, not a guess.
 */
export function manifestTierIndex(manifest: ModelManifestData): ManifestTierIndex {
  const cached = indexes.get(manifest);
  if (cached !== undefined) return cached;
  const index = new Map<string, ModelTier>();
  const conflicting = new Set<string>();
  for (const catalog of Object.values(manifest.providers ?? {})) {
    for (const entry of catalog.models) {
      if (entry.tier === undefined) continue;
      for (const id of [entry.slug, ...(entry.aliases ?? [])]) {
        const known = index.get(id);
        if (known !== undefined && known !== entry.tier) conflicting.add(id);
        index.set(id, entry.tier);
      }
    }
  }
  for (const id of conflicting) index.delete(id);
  indexes.set(manifest, index);
  return index;
}

/** `github-copilot/claude-sonnet-5.5` and `openrouter/anthropic/claude-opus-5.5` end in the model id. */
export const openCodeModelId = (slug: string) => slug.slice(slug.lastIndexOf("/") + 1);

const inheritTier = (
  models: ReadonlyArray<ServerProviderModel>,
  index: ManifestTierIndex,
): ReadonlyArray<ServerProviderModel> => {
  let changed = false;
  const next = models.map((model) => {
    if (model.tier !== undefined) return model;
    const tier = index.get(openCodeModelId(model.slug));
    if (tier === undefined) return model;
    changed = true;
    return { ...model, tier };
  });
  return changed ? next : models;
};

/**
 * OpenCode reports no tiers. A model that is exactly a model the manifest rates, by slug or
 * declared alias, uses that rating; every other OpenCode model stays unrated.
 */
export function withInheritedModelTiers(
  provider: ServerProvider,
  index: ManifestTierIndex,
): ServerProvider {
  if (provider.driver !== OPENCODE_DRIVER) return provider;
  const models = inheritTier(provider.models, index);
  const previous = provider.workspaceSnapshots;
  const snapshots = previous?.map((snapshot) => {
    if (snapshot.models === undefined) return snapshot;
    const snapshotModels = inheritTier(snapshot.models, index);
    return snapshotModels === snapshot.models ? snapshot : { ...snapshot, models: snapshotModels };
  });
  const snapshotsChanged = snapshots?.some((snapshot, i) => snapshot !== previous?.[i]) === true;
  if (models === provider.models && !snapshotsChanged) return provider;
  return { ...provider, models, ...(snapshotsChanged ? { workspaceSnapshots: snapshots } : {}) };
}
