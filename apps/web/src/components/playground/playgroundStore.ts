import { type EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { type PlaygroundCommand, type PlaygroundRoom } from "@drgloo/contracts/playground";
import { runAtomCommand, squashAtomCommandFailure } from "@drgloo/client-runtime/state/runtime";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { serverEnvironment } from "../../state/server";
import { create } from "zustand";

import { lastEntrySeq, mergeRoom } from "@drgloo/client-runtime/state/playground";

async function executePlayground(environmentId: EnvironmentId, input: PlaygroundCommand) {
  const result = await runAtomCommand(
    appAtomRegistry,
    serverEnvironment.playground,
    { environmentId, input },
    { reportFailure: false },
  );
  if (result._tag === "Failure") throw squashAtomCommandFailure(result);
  return result.value;
}

export interface PlaygroundEnvironmentState {
  readonly rooms: ReadonlyArray<PlaygroundRoom>;
  readonly loaded: boolean;
  /** Set when the server rejected the first request, such as an older server without rooms. */
  readonly unavailable: string | null;
}

const EMPTY: PlaygroundEnvironmentState = { rooms: [], loaded: false, unavailable: null };

interface PlaygroundStoreState {
  readonly byEnvironment: Readonly<Record<string, PlaygroundEnvironmentState>>;
}

export const usePlaygroundStore = create<PlaygroundStoreState>(() => ({ byEnvironment: {} }));

export const selectPlaygroundEnvironment =
  (environmentId: EnvironmentId | null) => (state: PlaygroundStoreState) =>
    environmentId === null ? EMPTY : (state.byEnvironment[environmentId] ?? EMPTY);

function put(environmentId: EnvironmentId, next: PlaygroundEnvironmentState) {
  usePlaygroundStore.setState((state) => ({
    byEnvironment: { ...state.byEnvironment, [environmentId]: next },
  }));
}

function read(environmentId: EnvironmentId): PlaygroundEnvironmentState {
  return usePlaygroundStore.getState().byEnvironment[environmentId] ?? EMPTY;
}

/** Newer rooms replace held ones; rooms the server no longer lists are dropped. */
function applyList(environmentId: EnvironmentId, rooms: ReadonlyArray<PlaygroundRoom>) {
  const held = new Map(read(environmentId).rooms.map((room) => [room.id, room] as const));
  put(environmentId, {
    rooms: rooms.map((room) => mergeRoom(held.get(room.id), room)),
    loaded: true,
    unavailable: null,
  });
}

function applyRooms(environmentId: EnvironmentId, rooms: ReadonlyArray<PlaygroundRoom>) {
  const current = read(environmentId);
  const byId = new Map(current.rooms.map((room) => [room.id, room] as const));
  for (const room of rooms) byId.set(room.id, mergeRoom(byId.get(room.id), room));
  put(environmentId, { ...current, rooms: [...byId.values()], loaded: true, unavailable: null });
}

const listing = new Map<string, Promise<void>>();

export function refreshPlaygroundRooms(environmentId: EnvironmentId): Promise<void> {
  const pending = listing.get(environmentId);
  if (pending) return pending;
  const request = executePlayground(environmentId, { action: "list" })
    .then((result) => applyList(environmentId, result.rooms))
    .catch((error: unknown) => {
      const current = read(environmentId);
      // Keep what is shown when a refresh fails; only a first request marks the server unavailable.
      if (!current.loaded) {
        put(environmentId, {
          ...current,
          unavailable: error instanceof Error ? error.message : String(error),
        });
      }
    })
    .finally(() => listing.delete(environmentId));
  listing.set(environmentId, request);
  return request;
}

const fetching = new Map<string, Promise<void>>();

/** Fetches one room's changes since the last entry held. */
export function refreshPlaygroundRoom(environmentId: EnvironmentId, roomId: string) {
  const key = `${environmentId}:${roomId}`;
  const pending = fetching.get(key);
  if (pending) return pending;
  const request = (async () => {
    let after = lastEntrySeq(read(environmentId).rooms.find((room) => room.id === roomId)) ?? 0;
    for (;;) {
      const result = await executePlayground(environmentId, { action: "get", roomId, after });
      applyRooms(environmentId, result.rooms);
      const room = result.rooms[0];
      const next = lastEntrySeq(room);
      if (!room || room.entries.length < 100 || next === undefined || next <= after) break;
      after = next;
    }
  })()
    .catch(() => undefined)
    .finally(() => fetching.delete(key));
  fetching.set(key, request);
  return request;
}

/** Sends a command and stores the rooms it returns. Rejects with the server's error. */
export async function sendPlaygroundCommand(
  environmentId: EnvironmentId,
  command: PlaygroundCommand,
): Promise<ReadonlyArray<PlaygroundRoom>> {
  const result = await executePlayground(environmentId, command);
  applyRooms(environmentId, result.rooms);
  return result.rooms;
}
