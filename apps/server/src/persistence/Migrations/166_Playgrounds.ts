import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS playground_rooms (
    id TEXT PRIMARY KEY, active INTEGER NOT NULL, snapshot TEXT NOT NULL
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS playground_requests (
    id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES playground_rooms(id)
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS playground_entries (
    room_id TEXT NOT NULL REFERENCES playground_rooms(id), seq INTEGER NOT NULL,
    seat_id TEXT, body TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY(room_id, seq)
  )`;
});
