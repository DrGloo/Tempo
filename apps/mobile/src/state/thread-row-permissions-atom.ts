import { enabledEnvironmentIds } from "@drgloo/client-runtime/state/connections";
import * as Atom from "effect/reactivity/Atom";
import { type EnvironmentId } from "@drgloo/contracts/baseSchemas";

import { environmentCatalog } from "../connection/catalog";
import { environmentServerConfigsAtom, serverEnvironment } from "./server";
import { environmentSession } from "./session";
import { createThreadRowPermissionsAtom } from "./thread-row-permissions";
import { threadHandoffEnvironment } from "./threadHandoff";

let previousEnabledEnvironmentIds: ReadonlyArray<EnvironmentId> = [];

const enabledEnvironmentIdsAtom = Atom.make((get) => {
  const next = Array.from(enabledEnvironmentIds(get(environmentCatalog.catalogValueAtom)));
  if (
    next.length === previousEnabledEnvironmentIds.length &&
    next.every((id, index) => id === previousEnabledEnvironmentIds[index])
  ) {
    return previousEnabledEnvironmentIds;
  }
  previousEnabledEnvironmentIds = next;
  return next;
}).pipe(Atom.withLabel("thread-row-permissions:environment-ids"));

export const threadRowPermissionsAtom = createThreadRowPermissionsAtom({
  environmentIdsAtom: enabledEnvironmentIdsAtom,
  configsAtom: environmentServerConfigsAtom,
  sessionStateAtom: environmentSession.sessionStateAtom,
  guestSharePermissionAtom: serverEnvironment.createGuestShare.permissionAtom,
  moveThreadPermissionAtom: threadHandoffEnvironment.start.permissionAtom,
});
