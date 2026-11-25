import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// Agent feedback was removed; its stored reports have no reader.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`DROP TABLE IF EXISTS agent_feedback`;
});
