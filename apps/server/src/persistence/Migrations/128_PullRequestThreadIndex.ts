import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // ProjectionStore.getThreadsWithPullRequests walks this instead of parsing every thread's
  // payload. Keep the WHERE identical to that query's; archived_at lets active sweeps filter here.
  // Migration 122 created an index under this name with a different predicate; IF NOT EXISTS would keep it.
  yield* sql`DROP INDEX IF EXISTS orchestration_v2_projection_threads_pull_requests_idx`;
  yield* sql`
    CREATE INDEX orchestration_v2_projection_threads_pull_requests_idx
    ON orchestration_v2_projection_threads(updated_at, thread_id, archived_at)
    WHERE deleted_at IS NULL
      AND (CASE WHEN json_valid(payload_json) THEN json_type(payload_json, '$.pullRequests[0]') END) IS NOT NULL
  `;
});
