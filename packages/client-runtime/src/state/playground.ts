import { type PlaygroundEntry, type PlaygroundRoom } from "@drgloo/contracts/playground";

/** Entries by sequence; an entry already held is never replaced or duplicated. */
export function mergeEntries(
  held: ReadonlyArray<PlaygroundEntry>,
  incoming: ReadonlyArray<PlaygroundEntry>,
): ReadonlyArray<PlaygroundEntry> {
  if (incoming.length === 0) return held;
  const seen = new Set(held.map((entry) => entry.seq));
  const added = incoming.filter((entry) => !seen.has(entry.seq));
  if (added.length === 0) return held;
  return [...held, ...added].sort((left, right) => left.seq - right.seq);
}

/** A room newer than the one held wins; its entries join the ones already fetched. */
export function mergeRoom(held: PlaygroundRoom | undefined, next: PlaygroundRoom): PlaygroundRoom {
  if (!held) return next;
  const entries = mergeEntries(held.entries, next.entries);
  if (next.version <= held.version) return entries === held.entries ? held : { ...held, entries };
  return { ...next, entries };
}

export function lastEntrySeq(
  room: Pick<PlaygroundRoom, "entries"> | undefined,
): number | undefined {
  return room?.entries.at(-1)?.seq;
}
