import { createServerEnvironmentAtoms } from "@drgloo/client-runtime/state/server";
import {
  createOutdatedServerDescriptionCommand,
  createOutdatedServerUpdateCommand,
} from "@drgloo/client-runtime/state/outdatedServerUpdate";
import { createEnvironmentServerConfigsAtom } from "@drgloo/client-runtime/state/shell";
import { Atom } from "effect/reactivity";

import { environmentCatalog } from "../connection/catalog";
import { connectionAtomRuntime } from "../connection/runtime";
import {
  resolveSyncedEnvironmentWallpaper,
  type WallpaperEnvironmentSource,
} from "../lib/wallpaperPreferences";
import { environmentSession } from "./session";

export const serverEnvironment = createServerEnvironmentAtoms(connectionAtomRuntime, {
  initialConfigValueAtom: environmentSession.initialConfigValueAtom,
  environmentThemes: true,
  usageLimitSources: true,
  usageLimitsCommand: true,
  providerCatalogsOnDemand: true,
  providerCatalogDigests: true,
  providerStatusDeltas: true,
  omitRefreshedProviders: true,
});
export const describeOutdatedServer = createOutdatedServerDescriptionCommand(connectionAtomRuntime);
export const updateOutdatedServer = createOutdatedServerUpdateCommand(connectionAtomRuntime);
export const environmentServerConfigsAtom = createEnvironmentServerConfigsAtom({
  catalogValueAtom: environmentCatalog.catalogValueAtom,
  serverConfigValueAtom: serverEnvironment.configValueAtom,
});

export const syncedEnvironmentWallpaperAtom = Atom.make((get): WallpaperEnvironmentSource | null =>
  resolveSyncedEnvironmentWallpaper(get(environmentServerConfigsAtom)),
).pipe(
  Atom.withEquality(
    (left: WallpaperEnvironmentSource | null, right: WallpaperEnvironmentSource | null) =>
      left === right ||
      (left !== null &&
        right !== null &&
        left.environmentId === right.environmentId &&
        left.themeId === right.themeId &&
        left.revision === right.revision),
  ),
  Atom.withLabel("mobile:synced-environment-wallpaper"),
);
