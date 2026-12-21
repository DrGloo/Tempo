import * as Schema from "effect/Schema";
import { ProjectId, ThreadId } from "./baseSchemas.ts";
import { ProviderInstanceId } from "./providerInstance.ts";
import { RuntimeMode } from "./providerPolicy.ts";

export const supportsPlaygroundMode = (
  modes: readonly RuntimeMode[] | undefined,
  mode: RuntimeMode,
) => !modes?.length || modes.includes(mode);

const label = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256));
const text = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(16000));
const seat = {
  name: label,
  role: text,
  providerInstanceId: ProviderInstanceId,
  model: label,
};
export const PlaygroundSeat = Schema.Struct({
  ...seat,
  id: label,
  threadId: Schema.NullOr(ThreadId),
});
export type PlaygroundSeat = typeof PlaygroundSeat.Type;
export const PlaygroundEntry = Schema.Struct({
  seq: Schema.Int,
  seatId: Schema.NullOr(label),
  text: Schema.String,
  createdAt: Schema.String,
});
export type PlaygroundEntry = typeof PlaygroundEntry.Type;
const config = {
  projectId: ProjectId,
  goal: text,
  runtimeMode: RuntimeMode,
  turnLimit: Schema.Int.check(Schema.isBetween({ minimum: 3, maximum: 20 })),
};
export const PlaygroundRoom = Schema.Struct({
  ...config,
  id: label,
  version: Schema.Int,
  seats: Schema.Array(PlaygroundSeat),
  status: Schema.Literals([
    "running",
    "pausing",
    "paused",
    "needs-input",
    "synthesizing",
    "stopping",
    "stopped",
    "completed",
    "exhausted",
  ]),
  reason: Schema.NullOr(Schema.String),
  turnsUsed: Schema.Int,
  currentSeatId: Schema.NullOr(label),
  entries: Schema.Array(PlaygroundEntry),
  workspace: Schema.String,
});
export type PlaygroundRoom = typeof PlaygroundRoom.Type;
export const PlaygroundCommand = Schema.Union([
  Schema.Struct({ action: Schema.Literal("list") }),
  Schema.Struct({
    action: Schema.Literal("get"),
    roomId: label,
    after: Schema.optional(Schema.Int),
  }),
  Schema.Struct({
    action: Schema.Literal("create"),
    requestId: label,
    ...config,
    seats: Schema.Array(Schema.Struct(seat)).check(Schema.isMinLength(2), Schema.isMaxLength(4)),
  }),
  Schema.Struct({
    action: Schema.Literals(["pause", "resume", "stop", "finish", "guide", "condense"]),
    requestId: label,
    roomId: label,
    version: Schema.Int,
    text: Schema.optional(text),
  }),
]);
export type PlaygroundCommand = typeof PlaygroundCommand.Type;
export const PlaygroundResult = Schema.Struct({ rooms: Schema.Array(PlaygroundRoom) });
export type PlaygroundResult = typeof PlaygroundResult.Type;
export class PlaygroundError extends Schema.TaggedError<PlaygroundError>()("PlaygroundError", {
  message: Schema.String,
}) {}
