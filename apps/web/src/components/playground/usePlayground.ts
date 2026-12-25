import { type EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { type PlaygroundRoom } from "@drgloo/contracts/playground";
import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { useEffect } from "react";

import { useConnectedEnvironmentIds } from "../../state/environments";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { serverEnvironment } from "../../state/server";
import {
  refreshPlaygroundRoom,
  refreshPlaygroundRooms,
  selectPlaygroundEnvironment,
  usePlaygroundStore,
} from "./playgroundStore";

const available = Atom.family((ids: readonly EnvironmentId[]) =>
  Atom.make((get) => ids.filter((id) => get(serverEnvironment.playgroundAvailable(id)))),
);

export function usePlaygroundEnvironments() {
  return useAtomValue(available(useConnectedEnvironmentIds()));
}

export function usePlaygroundEnvironment(environmentId: EnvironmentId | null) {
  return usePlaygroundStore(selectPlaygroundEnvironment(environmentId));
}

/** A room found across the connected environments' lists; the page and the sidebar share it. */
export interface PlaygroundRoomRef {
  readonly environmentId: EnvironmentId;
  readonly room: PlaygroundRoom;
}

export function usePlaygroundRoomRefs(): ReadonlyArray<PlaygroundRoomRef> {
  const connected = usePlaygroundEnvironments();
  const rooms = usePlaygroundStore((state) => state.byEnvironment);
  return connected.flatMap((environmentId) =>
    (rooms[environmentId]?.rooms ?? []).map((room) => ({ environmentId, room })),
  );
}

function watchRooms(environmentId: EnvironmentId, roomId?: string) {
  let dirty = false;
  let fetching = false;
  let disposed = false;
  async function refresh() {
    dirty = true;
    if (fetching) return;
    fetching = true;
    try {
      while (dirty) {
        if (disposed) break;
        dirty = false;
        if (roomId) await refreshPlaygroundRoom(environmentId, roomId);
        else await refreshPlaygroundRooms(environmentId);
      }
    } finally {
      fetching = false;
    }
  }
  const unsubscribe = appAtomRegistry.subscribe(
    serverEnvironment.playgroundChanges({ environmentId, input: {} }),
    (event) => {
      if (event._tag === "Success" && (!roomId || !event.value || event.value === roomId))
        void refresh();
    },
    { immediate: true },
  );
  void refresh();
  return () => {
    disposed = true;
    unsubscribe();
  };
}

export function usePlaygroundListSync(environmentIds: ReadonlyArray<EnvironmentId>) {
  const key = JSON.stringify(environmentIds);
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- register remote room change subscriptions
  useEffect(() => {
    const stops = (JSON.parse(key) as EnvironmentId[]).map((id) => watchRooms(id));
    return () => stops.forEach((stop) => stop());
  }, [key]);
}

export function usePlaygroundRoomSync(environmentId: EnvironmentId | null, roomId: string | null) {
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- fetch new public replies when this room changes
  useEffect(() => {
    if (environmentId && roomId) return watchRooms(environmentId, roomId);
  }, [environmentId, roomId]);
}
