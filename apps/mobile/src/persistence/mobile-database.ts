import type { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { SQLiteDatabase } from "expo-sqlite";

import { openClientDatabase, openClientDatabaseSync } from "../lib/launchDatabase";
import { setProjectFaviconDatabaseProvider } from "../lib/projectFaviconDatabaseCache";
import { decompressText } from "../native/textCompression";
import { setBootSnapshotDatabaseProvider } from "./boot-snapshot";
import {
  ClientCacheKind,
  ClientCacheSummaryRows,
  MobileDatabase,
  MobileDatabaseError,
  MobileDatabaseOperation,
  type ClientCacheSummaryRow,
  type StoredCacheRow,
  type StoredPreferencesJson,
} from "./mobile-database-service";

export {
  ClientCacheKind,
  MobileDatabase,
  MobileDatabaseError,
  type ClientCacheRow,
  type ClientCacheSummaryRow,
  type StoredCacheRow,
  type StoredPreferencesJson,
} from "./mobile-database-service";

export const MOBILE_DATABASE_SCHEMA_VERSION = 2;

const decodeClientCacheSummaryRows = Schema.decodeUnknownEffect(ClientCacheSummaryRows);

function databaseError(operation: typeof MobileDatabaseOperation.Type) {
  return (cause: unknown) => new MobileDatabaseError({ operation, cause });
}

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS client_cache (
    environment_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    cache_key TEXT NOT NULL,
    schema_version INTEGER NOT NULL,
    payload TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (environment_id, kind, cache_key)
  ) WITHOUT ROWID;

  CREATE INDEX IF NOT EXISTS client_cache_environment_updated
    ON client_cache (environment_id, updated_at DESC);

  CREATE TABLE IF NOT EXISTS client_preferences (
    singleton INTEGER PRIMARY KEY NOT NULL CHECK (singleton = 1),
    payload TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS client_boot_snapshot (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    schema_version INTEGER NOT NULL,
    payload TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`;

/** What the thread list draws before an environment's full shell and config are read. */
export interface HomeRow {
  readonly environmentId: EnvironmentId;
  readonly payload: string;
  /** JSON of `[hideTaggedThreads, hiddenThreadTags, threadGroupsEnabled, snoozePresets]`, null where not set. */
  readonly listSettings: string;
  /** As stored with the config, in any JSON type; null if another app version stored it. */
  readonly configDigest: unknown;
}

export interface HomeRows {
  readonly rows: ReadonlyArray<HomeRow>;
  /** Environments with no shell stored at all, such as one that never connected. */
  readonly withoutShell: ReadonlyArray<EnvironmentId>;
}

function migrateDatabaseSync(database: SQLiteDatabase): void {
  database.execSync(
    "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
  );
  const schema = database.getFirstSync<{ readonly user_version: number }>("PRAGMA user_version");
  if ((schema?.user_version ?? 0) < MOBILE_DATABASE_SCHEMA_VERSION) {
    database.withTransactionSync(() => {
      database.execSync(SCHEMA_SQL);
      database.execSync(`PRAGMA user_version = ${MOBILE_DATABASE_SCHEMA_VERSION};`);
    });
  }
}

function openMigratedDatabaseSync(): SQLiteDatabase {
  const database = openClientDatabaseSync();
  try {
    migrateDatabaseSync(database);
    return database;
  } catch (cause) {
    database.closeSync?.();
    throw cause;
  }
}

let earlyBootDatabase: SQLiteDatabase | null = null;
let managedDatabase: SQLiteDatabase | null = null;
let closingDatabase: SQLiteDatabase | null = null;
let databaseReady: Promise<unknown> | undefined;

/** Returns the open SQLite database synchronously for boot-snapshot reads and flushes, or null. */
export function getSharedMobileDatabaseSync(): SQLiteDatabase | null {
  if (managedDatabase !== null) {
    return managedDatabase === closingDatabase ? null : managedDatabase;
  }
  if (earlyBootDatabase !== null) return earlyBootDatabase;
  try {
    earlyBootDatabase = openMigratedDatabaseSync();
    return earlyBootDatabase;
  } catch {
    return null;
  }
}

/** Releases an early boot handle if tests swap the underlying SQLite mock. */
export function resetSharedMobileDatabaseForTests(): void {
  if (earlyBootDatabase !== null) {
    try {
      earlyBootDatabase.closeSync?.();
    } catch {
      // Ignore close failures in test teardown.
    }
    earlyBootDatabase = null;
  }
  managedDatabase = null;
  closingDatabase = null;
}

setBootSnapshotDatabaseProvider(getSharedMobileDatabaseSync);
setProjectFaviconDatabaseProvider(getSharedMobileDatabaseSync);

// The kind is `shell`, since an older app version cannot list a kind it does not know.
const SHELL_KEY = "snapshot";
export const HOME_KEY = "home";

/**
 * Blocks the JS thread to read one small row per environment before the first screen draws.
 * Shares the connection `MobileDatabase` opens. Names nothing when the rows cannot be read. Leaves
 * out a row whose shell was written or deleted without it, as an older app version does.
 */
export function readHomeRowsSync(
  environmentIds: ReadonlyArray<EnvironmentId>,
  schemaVersion: number,
  configSchemaVersion: number,
  open: () => Pick<SQLiteDatabase, "getAllSync" | "closeAsync"> = openClientDatabaseSync,
): HomeRows {
  if (environmentIds.length === 0) return { rows: [], withoutShell: [] };
  try {
    const database = open();
    try {
      const placeholders = environmentIds.map(() => "?").join(", ");
      const withShell = new Set(
        database
          .getAllSync<{ readonly environmentId: EnvironmentId }>(
            `SELECT environment_id AS environmentId FROM client_cache
             WHERE environment_id IN (${placeholders})
               AND kind = 'shell' AND cache_key = '${SHELL_KEY}'`,
            ...environmentIds,
          )
          .map(({ environmentId }) => environmentId),
      );
      const rows = database.getAllSync<HomeRow>(
        `SELECT home.environment_id AS environmentId, home.payload,
           json_extract(
             config.payload,
             '$.config.settings.hideTaggedThreads',
             '$.config.settings.hiddenThreadTags',
             '$.config.settings.threadGroupsEnabled',
             '$.config.settings.snoozePresets'
           ) AS listSettings,
           CASE WHEN config.schema_version = ? THEN json_extract(config.payload, '$.digest') END
             AS configDigest
         FROM client_cache AS home
         CROSS JOIN client_cache AS shell INDEXED BY client_cache_environment_updated
           ON shell.environment_id = home.environment_id AND shell.updated_at = home.updated_at
           AND shell.kind = 'shell' AND shell.cache_key = '${SHELL_KEY}'
         CROSS JOIN client_cache AS config
           ON config.environment_id = home.environment_id
           AND config.kind = 'server-config' AND config.cache_key = 'config'
           AND json_valid(config.payload)
         WHERE home.environment_id IN (${placeholders})
           AND home.kind = 'shell' AND home.cache_key = '${HOME_KEY}' AND home.schema_version = ?`,
        configSchemaVersion,
        ...environmentIds,
        schemaVersion,
      );
      return { rows, withoutShell: environmentIds.filter((id) => !withShell.has(id)) };
    } finally {
      const close = () => database.closeAsync().catch(() => undefined);
      void (databaseReady ?? Promise.resolve()).then(close, close);
    }
  } catch {
    return { rows: [], withoutShell: [] };
  }
}

/** At launch every environment reads these at the same time. */
const GROUPED_KINDS: ReadonlySet<ClientCacheKind> = new Set(["shell", "server-config"]);

interface GroupedRead {
  readonly params: readonly [EnvironmentId, ClientCacheKind, string];
  readonly resolve: (row: StoredCacheRow | undefined) => void;
  readonly reject: (cause: unknown) => void;
}

function makeGroupedReads(
  ready: Promise<unknown>,
  query: (sql: string, params: ReadonlyArray<string>) => Promise<ReadonlyArray<unknown>>,
) {
  let waiting: Array<GroupedRead> = [];
  let running = false;
  const run = async () => {
    running = true;
    await ready;
    while (waiting.length > 0) {
      const group = waiting;
      waiting = [];
      try {
        const rows = (await query(
          `WITH wanted(position, environment_id, kind, cache_key) AS (
             VALUES ${group.map((_, position) => `(${position}, ?, ?, ?)`).join(", ")}
           )
           SELECT wanted.position, cache.payload, cache.updated_at AS updatedAt
           FROM wanted CROSS JOIN client_cache AS cache
             ON cache.environment_id = wanted.environment_id
             AND cache.kind = wanted.kind AND cache.cache_key = wanted.cache_key`,
          group.flatMap(({ params }) => params),
        )) as ReadonlyArray<StoredCacheRow & { readonly position: number }>;
        const byPosition = new Map(rows.map((row) => [row.position, row]));
        group.forEach((read, position) => read.resolve(byPosition.get(position)));
      } catch (cause) {
        for (const read of group) read.reject(cause);
      }
    }
    running = false;
  };
  return (...params: GroupedRead["params"]) => {
    const row = new Promise<StoredCacheRow | undefined>((resolve, reject) => {
      waiting.push({ params, resolve, reject });
      if (!running) void run();
    });
    row.catch(() => undefined);
    return row;
  };
}

type DatabaseReady =
  | { readonly _tag: "Success"; readonly database: SQLiteDatabase }
  | { readonly _tag: "Failure"; readonly error: MobileDatabaseError };

const makeLazy = Effect.fnUntraced(function* (open: () => Promise<SQLiteDatabase>) {
  let closed = false;
  let openedDatabase: SQLiteDatabase | null = null;

  const readyPromise: Promise<DatabaseReady> = (async (): Promise<DatabaseReady> => {
    let database: SQLiteDatabase;
    try {
      database = await open();
    } catch (cause) {
      return { _tag: "Failure", error: databaseError("open")(cause) };
    }
    if (closed) {
      await database.closeAsync().catch(() => undefined);
      return { _tag: "Failure", error: databaseError("close")(new Error("Database closed.")) };
    }
    openedDatabase = database;
    managedDatabase = database;
    try {
      // The timeout and foreign keys hold per connection, so every open sets them.
      await database.execAsync(
        "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
      );
      const schema = await database.getFirstAsync<{ readonly user_version: number }>(
        "PRAGMA user_version",
      );
      if ((schema?.user_version ?? 0) < MOBILE_DATABASE_SCHEMA_VERSION) {
        await database.withExclusiveTransactionAsync(async (transaction) => {
          await transaction.execAsync(SCHEMA_SQL);
        });
        await database.execAsync(`PRAGMA user_version = ${MOBILE_DATABASE_SCHEMA_VERSION};`);
      }
      return { _tag: "Success", database };
    } catch (cause) {
      return { _tag: "Failure", error: databaseError("migrate")(cause) };
    }
  })();

  databaseReady = readyPromise;

  yield* Effect.addFinalizer(() =>
    Effect.promise(async () => {
      closed = true;
      const ready = await readyPromise;
      const handle = openedDatabase ?? (ready._tag === "Success" ? ready.database : null);
      if (handle !== null) {
        if (managedDatabase === handle) closingDatabase = handle;
        await handle.closeAsync().catch(() => undefined);
        if (closingDatabase === handle) closingDatabase = null;
        if (managedDatabase === handle) managedDatabase = null;
      }
    }),
  );

  const withDatabase = <A>(
    operation: typeof MobileDatabaseOperation.Type,
    run: (database: SQLiteDatabase) => Promise<A>,
  ): Effect.Effect<A, MobileDatabaseError> =>
    Effect.promise(() => readyPromise).pipe(
      Effect.flatMap((ready) =>
        ready._tag === "Failure"
          ? Effect.fail(ready.error)
          : Effect.tryPromise({
              try: () => run(ready.database),
              catch: databaseError(operation),
            }),
      ),
    );

  const counter = () => {
    const counts = new Map<string, number>();
    return {
      add: (scope: string) => counts.set(scope, (counts.get(scope) ?? 0) + 1),
      total: (...scopes: ReadonlyArray<string>) =>
        scopes.reduce((total, scope) => total + (counts.get(scope) ?? 0), 0),
    };
  };
  const ALL = "";
  const changes = counter();
  const clears = counter();
  const cacheRevision = (environmentId: EnvironmentId, kind: ClientCacheKind) =>
    changes.total(ALL, environmentId, `${environmentId}:${kind}`);
  const clearCount = (environmentId: EnvironmentId) => clears.total(ALL, environmentId);

  let lastWrite: Promise<unknown> = readyPromise;
  const write = (
    operation: typeof MobileDatabaseOperation.Type,
    scopes: ReadonlyArray<string>,
    run: (database: SQLiteDatabase) => Promise<unknown>,
  ): Effect.Effect<boolean, MobileDatabaseError> =>
    Effect.suspend(() => {
      scopes.forEach(changes.add);
      const written = lastWrite.then(async () => {
        try {
          const ready = await readyPromise;
          return ready._tag === "Success" && (await run(ready.database)) !== false;
        } finally {
          scopes.forEach(changes.add);
        }
      });
      lastWrite = written.catch(() => undefined);
      return withDatabase(operation, () => written);
    });
  const clear = (scope: string, run: (database: SQLiteDatabase) => Promise<unknown>) =>
    Effect.suspend(() => {
      clears.add(scope);
      return write(scope === ALL ? "clear-all-caches" : "clear-environment-cache", [scope], run);
    }).pipe(Effect.asVoid);

  const readGrouped = makeGroupedReads(readyPromise, async (sql, params) => {
    const ready = await readyPromise;
    if (ready._tag === "Failure") return [];
    return ready.database.getAllAsync(sql, ...params);
  });
  const ahead = new Map<
    string,
    { readonly revision: number; readonly row: Promise<StoredCacheRow | undefined> }
  >();

  const loadCacheRow = Effect.fn("MobileDatabase.loadCacheRow")(function* (
    environmentId: EnvironmentId,
    kind: ClientCacheKind,
    cacheKey: string,
  ) {
    if (GROUPED_KINDS.has(kind)) {
      const key = `${environmentId}:${kind}:${cacheKey}`;
      const early = ahead.get(key);
      ahead.delete(key);
      const row =
        early?.revision === cacheRevision(environmentId, kind)
          ? early.row
          : readGrouped(environmentId, kind, cacheKey);
      return Option.fromNullishOr(yield* withDatabase("load-cache", () => row));
    }
    const now = yield* Clock.currentTimeMillis;
    const row = yield* withDatabase("load-cache", async (database) => {
      const stored = await database.getFirstAsync<{
        readonly payload: string | Uint8Array;
        readonly updatedAt: number;
      }>(
        `SELECT payload, updated_at AS updatedAt
               FROM client_cache
               WHERE environment_id = ? AND kind = ? AND cache_key = ?
                 AND (kind != 'pull-request' OR updated_at >= ?)`,
        environmentId,
        kind,
        cacheKey,
        now - 30 * 24 * 60 * 60_000,
      );
      if (!stored) return null;
      const payload =
        stored.payload instanceof Uint8Array
          ? await decompressText(stored.payload)
          : stored.payload;
      return payload === null ? null : { payload, updatedAt: stored.updatedAt };
    });
    return Option.fromNullOr(row);
  });

  return {
    readyPromise,
    service: MobileDatabase.of({
      cacheRevision,
      clearCount,
      readAhead: (environmentId, kind, cacheKey) => {
        const key = `${environmentId}:${kind}:${cacheKey}`;
        if (ahead.has(key)) return;
        const row = readGrouped(environmentId, kind, cacheKey);
        ahead.set(key, { revision: cacheRevision(environmentId, kind), row });
      },
      loadCacheRow,
      loadCache: Effect.fn("MobileDatabase.loadCache")((environmentId, kind, cacheKey) =>
        loadCacheRow(environmentId, kind, cacheKey).pipe(
          Effect.map(Option.map(({ payload }) => payload)),
        ),
      ),
      listCache: Effect.fn("MobileDatabase.listCache")((kind) =>
        withDatabase("list-cache", (database) =>
          database.getAllAsync<{ readonly payload: string }>(
            "SELECT payload FROM client_cache WHERE kind = ? ORDER BY updated_at",
            kind,
          ),
        ).pipe(Effect.map((rows) => rows.map((row) => row.payload))),
      ),
      saveCache: Effect.fn("MobileDatabase.saveCache")(
        (environmentId, kind, cacheKey, schemaVersion, payload) =>
          write("save-cache", [`${environmentId}:${kind}`], async (database) => {
            if (
              kind === "pull-request" &&
              typeof payload === "string" &&
              new TextEncoder().encode(payload).length > 4 * 1024 * 1024
            )
              return;
            const save = async (transaction: SQLiteDatabase) => {
              await transaction.runAsync(
                `INSERT INTO client_cache
                  (environment_id, kind, cache_key, schema_version, payload, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?)
                 ON CONFLICT (environment_id, kind, cache_key) DO UPDATE SET
                   schema_version = excluded.schema_version,
                   payload = excluded.payload,
                   updated_at = excluded.updated_at`,
                environmentId,
                kind,
                cacheKey,
                schemaVersion,
                payload,
                Date.now(),
              );
              if (kind === "pull-request") {
                await transaction.runAsync(
                  `DELETE FROM client_cache
                   WHERE environment_id = ? AND kind = 'pull-request' AND cache_key IN (
                     SELECT cache_key FROM (
                       SELECT cache_key, updated_at,
                         ROW_NUMBER() OVER (ORDER BY updated_at DESC, cache_key) AS position,
                         SUM(octet_length(payload)) OVER (
                           ORDER BY updated_at DESC, cache_key
                         ) AS total_bytes
                       FROM client_cache WHERE environment_id = ? AND kind = 'pull-request'
                     ) WHERE position > 256 OR total_bytes > 33554432 OR updated_at < ?
                   )`,
                  environmentId,
                  environmentId,
                  Date.now() - 30 * 24 * 60 * 60_000,
                );
              }
            };
            await save(database);
          }).pipe(Effect.asVoid),
      ),
      saveCaches: Effect.fn("MobileDatabase.saveCaches")((environmentId, rows, clearsBefore) =>
        write(
          "save-cache",
          rows.map(({ kind }) => `${environmentId}:${kind}`),
          async (database) => {
            if (clearCount(environmentId) !== clearsBefore) return false;
            const now = Date.now();
            return database.runAsync(
              `INSERT INTO client_cache
                 (environment_id, kind, cache_key, schema_version, payload, updated_at)
               VALUES ${rows.map(() => "(?, ?, ?, ?, ?, ?)").join(", ")}
               ON CONFLICT (environment_id, kind, cache_key) DO UPDATE SET
                 schema_version = excluded.schema_version,
                 payload = excluded.payload,
                 updated_at = excluded.updated_at`,
              ...rows.flatMap((row) => [
                environmentId,
                row.kind,
                row.cacheKey,
                row.schemaVersion,
                row.payload,
                now,
              ]),
            );
          },
        ),
      ),
      addHomeRow: Effect.fn("MobileDatabase.addHomeRow")(
        (environmentId, schemaVersion, payload, shellUpdatedAt, shellRevision) =>
          write("save-cache", [`${environmentId}:shell`], async (database) => {
            if (cacheRevision(environmentId, "shell") !== shellRevision + 1) return false;
            return database.runAsync(
              `INSERT INTO client_cache
                 (environment_id, kind, cache_key, schema_version, payload, updated_at)
               SELECT environment_id, kind, '${HOME_KEY}', ?, ?, updated_at
               FROM client_cache INDEXED BY client_cache_environment_updated
               WHERE environment_id = ? AND updated_at = ?
                 AND kind = 'shell' AND cache_key = '${SHELL_KEY}'
               ON CONFLICT (environment_id, kind, cache_key) DO UPDATE SET
                 schema_version = excluded.schema_version,
                 payload = excluded.payload,
                 updated_at = excluded.updated_at`,
              schemaVersion,
              payload,
              environmentId,
              shellUpdatedAt,
            );
          }).pipe(Effect.asVoid),
      ),
      removeCache: Effect.fn("MobileDatabase.removeCache")((environmentId, kind, cacheKey) =>
        write("remove-cache", [`${environmentId}:${kind}`], (database) =>
          database.runAsync(
            `DELETE FROM client_cache
                     WHERE environment_id = ? AND kind = ? AND cache_key = ?`,
            environmentId,
            kind,
            cacheKey,
          ),
        ).pipe(Effect.asVoid),
      ),
      clearCacheKind: Effect.fn("MobileDatabase.clearCacheKind")((environmentId, kind) =>
        write("clear-cache-kind", [`${environmentId}:${kind}`], (database) =>
          database.runAsync(
            "DELETE FROM client_cache WHERE environment_id = ? AND kind = ?",
            environmentId,
            kind,
          ),
        ).pipe(Effect.asVoid),
      ),
      clearEnvironmentCache: Effect.fn("MobileDatabase.clearEnvironmentCache")((environmentId) =>
        clear(environmentId, (database) =>
          database.runAsync("DELETE FROM client_cache WHERE environment_id = ?", environmentId),
        ),
      ),
      clearAllCaches: clear(ALL, (database) => database.runAsync("DELETE FROM client_cache")),
      inspectCaches: withDatabase("inspect-caches", (database) =>
        database.getAllAsync<unknown>(`
              SELECT
                environment_id AS environmentId,
                kind,
                COUNT(*) AS recordCount,
                COALESCE(SUM(LENGTH(CAST(payload AS BLOB))), 0) AS payloadBytes
              FROM client_cache
              GROUP BY environment_id, kind
              ORDER BY environment_id, kind
            `),
      ).pipe(
        Effect.flatMap((rows) =>
          decodeClientCacheSummaryRows(rows).pipe(Effect.mapError(databaseError("inspect-caches"))),
        ),
        Effect.map((rows): ReadonlyArray<ClientCacheSummaryRow> =>
          rows.map((row) => ({
            environmentId: row.environmentId as EnvironmentId,
            kind: row.kind,
            recordCount: row.recordCount,
            payloadBytes: row.payloadBytes,
          })),
        ),
      ),
      loadPreferencesJson: withDatabase("load-preferences", (database) =>
        database.getFirstAsync<StoredPreferencesJson>(
          `SELECT payload, updated_at AS updatedAt
               FROM client_preferences
               WHERE singleton = 1`,
        ),
      ).pipe(Effect.map(Option.fromNullishOr)),
      savePreferencesJson: Effect.fn("MobileDatabase.savePreferencesJson")((payload, updatedAt) =>
        withDatabase("save-preferences", (database) =>
          database.runAsync(
            `INSERT INTO client_preferences (singleton, payload, updated_at)
                 VALUES (1, ?, ?)
                 ON CONFLICT (singleton) DO UPDATE SET
                   payload = excluded.payload,
                   updated_at = excluded.updated_at`,
            payload,
            updatedAt,
          ),
        ).pipe(Effect.asVoid),
      ),
    }),
  };
});

/** Waits until the database is open, which `layer` does not. */
export const make = (open: () => Promise<SQLiteDatabase>) =>
  makeLazy(open).pipe(
    Effect.flatMap(({ readyPromise, service }) =>
      Effect.promise(() => readyPromise).pipe(Effect.as(service)),
    ),
  );

export const layer = Layer.effect(
  MobileDatabase,
  makeLazy(openClientDatabase).pipe(Effect.map(({ service }) => service)),
);
