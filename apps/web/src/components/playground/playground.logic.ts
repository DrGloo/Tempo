import {
  type PlaygroundEntry,
  type PlaygroundRoom,
  type PlaygroundSeat,
} from "@drgloo/contracts/playground";

export const PLAYGROUND_MIN_SEATS = 2;
export const PLAYGROUND_MAX_SEATS = 4;
const PLAYGROUND_MAX_TURNS = 20;

export type PlaygroundStatus = PlaygroundRoom["status"];

export interface PlannedTurn {
  readonly slot: number;
  readonly seatIndex: number;
  readonly kind: "work" | "synthesis";
}

/** Two rounds plus one synthesis. */
export function defaultTurnLimit(seatCount: number): number {
  return Math.min(PLAYGROUND_MAX_TURNS, seatCount * 2 + 1);
}

export function turnLimitBounds(seatCount: number) {
  return { min: seatCount + 1, max: PLAYGROUND_MAX_TURNS };
}

export function clampTurnLimit(limit: number, seatCount: number): number {
  const { min, max } = turnLimitBounds(seatCount);
  return Number.isFinite(limit) ? Math.min(max, Math.max(min, Math.round(limit))) : min;
}

/** Roster order, with the last slot reserved for the first seat to summarize. */
export function planTurns(seatCount: number, limit: number): ReadonlyArray<PlannedTurn> {
  if (seatCount < 1 || limit < 1) return [];
  return Array.from({ length: limit }, (_, slot) =>
    slot === limit - 1
      ? { slot, seatIndex: 0, kind: "synthesis" as const }
      : { slot, seatIndex: slot % seatCount, kind: "work" as const },
  );
}

/** Slots not yet charged; an in-flight run already counts as used. */
export function upcomingTurns(room: Pick<PlaygroundRoom, "seats" | "turnLimit" | "turnsUsed">) {
  return planTurns(room.seats.length, room.turnLimit).slice(room.turnsUsed);
}

export function isClosedStatus(status: PlaygroundStatus): boolean {
  return status === "stopped" || status === "completed" || status === "exhausted";
}

export function isLiveStatus(status: PlaygroundStatus): boolean {
  return !isClosedStatus(status);
}

export function roomNeedsAttention(room: Pick<PlaygroundRoom, "status">): boolean {
  return room.status === "needs-input" || room.status === "paused";
}

export interface PlaygroundActions {
  readonly pause: boolean;
  readonly resume: boolean;
  readonly finish: boolean;
  readonly stop: boolean;
  readonly guide: boolean;
  readonly condense: boolean;
}

export function playgroundActions(
  room: Pick<PlaygroundRoom, "status" | "reason">,
): PlaygroundActions {
  const { status } = room;
  return {
    pause: status === "running",
    resume: status === "paused",
    finish: status === "running" || status === "paused",
    stop: isLiveStatus(status) && status !== "stopping",
    guide: isLiveStatus(status) && status !== "stopping" && status !== "synthesizing",
    condense:
      status === "paused" &&
      room.reason?.startsWith("Approve a shorter handoff covering entries through ") === true,
  };
}

export function seatForEntry(
  room: Pick<PlaygroundRoom, "seats">,
  entry: Pick<PlaygroundEntry, "seatId">,
): PlaygroundSeat | null {
  return entry.seatId === null
    ? null
    : (room.seats.find((seat) => seat.id === entry.seatId) ?? null);
}

/** The reply a closed room ends on: the first seat's last public entry. */
export function finalReport(
  room: Pick<PlaygroundRoom, "status" | "seats" | "entries">,
): PlaygroundEntry | null {
  if (room.status !== "completed") return null;
  const first = room.seats[0];
  if (!first) return null;
  for (let index = room.entries.length - 1; index >= 0; index -= 1) {
    if (room.entries[index]!.seatId === first.id) return room.entries[index]!;
  }
  return null;
}

/** How many accepted runs each provider instance and model pair is planned to spend. */
export function plannedRunsBySeat(
  seats: ReadonlyArray<unknown>,
  limit: number,
): ReadonlyArray<number> {
  const counts = seats.map(() => 0);
  for (const turn of planTurns(seats.length, limit)) counts[turn.seatIndex]! += 1;
  return counts;
}
