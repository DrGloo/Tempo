import { PlaygroundError, type PlaygroundEntry } from "@drgloo/contracts/playground";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { Snapshot } from "./rotation.ts";

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Snapshot));
export const makeStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const read = Effect.fn("PlaygroundStore.read")(function* (id: string) {
    const [row] = yield* sql<{
      snapshot: string;
    }>`SELECT snapshot FROM playground_rooms WHERE id=${id}`;
    if (!row) return yield* new PlaygroundError({ message: "Playground does not exist." });
    return yield* decode(row.snapshot);
  });
  const save = Effect.fn("PlaygroundStore.save")(function* (state: Snapshot) {
    const room = { ...state.room, version: state.room.version + 1 };
    const next = { ...state, room };
    const active =
      state.intent || ["running", "synthesizing", "pausing", "stopping"].includes(room.status)
        ? 1
        : 0;
    yield* sql`INSERT INTO playground_rooms(id, active, snapshot) VALUES (${room.id},${active},${JSON.stringify(next)})
      ON CONFLICT(id) DO UPDATE SET active=excluded.active,snapshot=excluded.snapshot`;
    return next;
  });
  const append = Effect.fn("PlaygroundStore.append")(function* (
    state: Snapshot,
    seatId: string | null,
    text: string,
  ) {
    const seq = state.seq + 1;
    yield* sql`INSERT INTO playground_entries(room_id,seq,seat_id,body,created_at)
      VALUES (${state.room.id},${seq},${seatId},${text},${new Date().toISOString()})`;
    return { ...state, seq };
  });
  const entries = (id: string, after = 0, limit = 100) => sql<PlaygroundEntry>`
    SELECT seq, seat_id AS seatId, body AS text, created_at AS createdAt FROM playground_entries
    WHERE room_id=${id} AND seq>${after} ORDER BY seq LIMIT ${limit}`;
  return { sql, read, save, append, entries, decode };
});
