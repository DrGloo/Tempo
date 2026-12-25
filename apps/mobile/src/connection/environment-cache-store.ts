import {
  ORCHESTRATION_CACHE_SCHEMA_VERSION,
  COMPACT_THREAD_CACHE_SCHEMA_VERSION,
  decodeStoredThreadSnapshot,
  Persistence,
  makeServerConfigReuse,
  makeStoredShellSnapshotEncoder,
  makeStoredThreadSnapshotEncoder,
  makeThreadCacheWriteOrder,
  storedThreadIsOlderThan,
  yieldToHostTimer,
} from "@drgloo/client-runtime/platform";
import { decodeStoredShellSnapshot } from "@drgloo/client-runtime/state/shell";
import { type EnvironmentId, ThreadId } from "@drgloo/contracts/baseSchemas";
import { VcsListRefsResult } from "@drgloo/contracts/git";
import { ServerConfig, ServerProviders } from "@drgloo/contracts/server";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { compressText } from "../native/textCompression";
import * as MobileDatabase from "../persistence/mobile-database";
import {
  clearBootSnapshotEnvironment,
  readBootSnapshotSync,
  updateBootSnapshot,
} from "../persistence/boot-snapshot";
import { onPostLaunchIdleReady } from "../features/home/home-launch-splash";
import { waitUntilScrollIdle } from "../lib/list-scroll-activity";
import {
  attachProjectFaviconDatabase,
  projectFaviconDatabaseCache,
} from "../lib/projectFaviconDatabaseCache";
import { forgetEnvironmentLaunchHint, refreshLaunchHintForEnvironment } from "./launch-hint";

const yieldToScrollIdle = yieldToHostTimer.pipe(Effect.andThen(waitUntilScrollIdle));

const SERVER_CONFIG_CACHE_SCHEMA_VERSION = 1;
const VCS_REFS_CACHE_SCHEMA_VERSION = 1;
const MAX_BOOT_THREAD_SEQUENCES = 20;

const StoredServerConfig = Schema.Struct({
  schemaVersion: Schema.Literal(SERVER_CONFIG_CACHE_SCHEMA_VERSION),
  environmentId: Schema.String,
  config: ServerConfig,
});
const StoredVcsRefs = Schema.Struct({
  schemaVersion: Schema.Literal(VCS_REFS_CACHE_SCHEMA_VERSION),
  environmentId: Schema.String,
  cwd: Schema.String,
  refs: VcsListRefsResult,
});

const decodeStoredServerConfig = Schema.decodeUnknownEffect(
  Schema.fromJsonString(StoredServerConfig),
);
const encodeProvider = Schema.encodeEffect(ServerProviders);
type EncodedProviders = typeof ServerProviders.Encoded;
const encodeServerConfigEnvelope = Schema.encodeEffect(
  Schema.fromJsonString(
    StoredServerConfig.mapFields((fields) => ({
      ...fields,
      config: fields.config.mapFields((config) => ({
        ...config,
        providers: Schema.Array(Schema.Unknown),
      })),
    })),
  ),
);
const decodeStoredVcsRefs = Schema.decodeUnknownEffect(Schema.fromJsonString(StoredVcsRefs));
const encodeStoredVcsRefs = Schema.encodeEffect(Schema.fromJsonString(StoredVcsRefs));

function parseShellCacheOrigin(value: unknown): Persistence.ShellCacheOrigin | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const databaseMigration =
    record.databaseMigration === null
      ? null
      : typeof record.databaseMigration === "number" && Number.isInteger(record.databaseMigration)
        ? record.databaseMigration
        : undefined;
  if (
    typeof record.serverVersion !== "string" ||
    databaseMigration === undefined ||
    typeof record.omitIdleSubagents !== "boolean" ||
    typeof record.omitOlderSettled !== "boolean" ||
    typeof record.snapshotAt !== "number" ||
    !Number.isFinite(record.snapshotAt)
  ) {
    return undefined;
  }
  return {
    serverVersion: record.serverVersion,
    databaseMigration,
    omitIdleSubagents: record.omitIdleSubagents,
    omitOlderSettled: record.omitOlderSettled,
    snapshotAt: record.snapshotAt,
  };
}

export function readBootSyncCursorForEnvironment(environmentId: EnvironmentId) {
  const raw = readBootSnapshotSync()?.syncCursors?.[environmentId];
  if (raw === undefined) return undefined;
  const shellSequence =
    typeof raw.shellSequence === "number" && Number.isInteger(raw.shellSequence)
      ? raw.shellSequence
      : undefined;
  const origin = parseShellCacheOrigin(raw.origin);
  const knownProjectIdentities =
    typeof raw.knownProjectIdentities === "string" ? raw.knownProjectIdentities : undefined;
  const knownConfigDigest =
    typeof raw.knownConfigDigest === "string" && raw.knownConfigDigest.length > 0
      ? raw.knownConfigDigest
      : undefined;
  const activeThreadId =
    typeof raw.activeThreadId === "string" && raw.activeThreadId.length > 0
      ? ThreadId.make(raw.activeThreadId)
      : undefined;
  const threadSequence =
    typeof raw.threadSequence === "number" && Number.isInteger(raw.threadSequence)
      ? raw.threadSequence
      : undefined;
  let threadSequences: Map<ThreadId, number> | undefined;
  if (raw.threadSequences !== undefined) {
    for (const [key, seq] of Object.entries(raw.threadSequences)) {
      if (key.length > 0 && typeof seq === "number" && Number.isInteger(seq)) {
        (threadSequences ??= new Map()).set(ThreadId.make(key), seq);
      }
    }
  }
  if (
    shellSequence === undefined &&
    origin === undefined &&
    knownProjectIdentities === undefined &&
    knownConfigDigest === undefined &&
    activeThreadId === undefined &&
    threadSequence === undefined &&
    threadSequences === undefined
  ) {
    return undefined;
  }
  return {
    ...(shellSequence !== undefined ? { shellSequence } : {}),
    ...(origin !== undefined ? { origin } : {}),
    ...(knownProjectIdentities !== undefined ? { knownProjectIdentities } : {}),
    ...(knownConfigDigest !== undefined ? { knownConfigDigest } : {}),
    ...(activeThreadId !== undefined ? { activeThreadId } : {}),
    ...(threadSequence !== undefined ? { threadSequence } : {}),
    ...(threadSequences !== undefined ? { threadSequences } : {}),
  };
}

function mergeBoundedThreadSequences(
  existing: Readonly<Record<string, number>> | undefined,
  threadId: string,
  sequence: number,
): Readonly<Record<string, number>> {
  const entries = Object.entries(existing ?? {}).filter(([id]) => id !== threadId);
  entries.push([threadId, sequence]);
  return Object.fromEntries(entries.slice(-MAX_BOOT_THREAD_SEQUENCES));
}

function clearBootThreadCursor(environmentId: EnvironmentId, threadId: ThreadId): void {
  const existingCursor = readBootSnapshotSync()?.syncCursors?.[environmentId];
  if (existingCursor === undefined) return;
  const hasThreadInMap =
    existingCursor.threadSequences !== undefined && threadId in existingCursor.threadSequences;
  const isActive = existingCursor.activeThreadId === threadId;
  if (!hasThreadInMap && !isActive) return;
  const nextThreadSequences =
    existingCursor.threadSequences === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(existingCursor.threadSequences).filter(([id]) => id !== threadId),
        );
  const {
    activeThreadId: _activeThreadId,
    threadSequence: _threadSequence,
    threadSequences: _threadSequences,
    ...rest
  } = existingCursor;
  updateBootSnapshot({
    syncCursors: {
      [environmentId]: {
        ...rest,
        ...(!isActive && existingCursor.activeThreadId !== undefined
          ? { activeThreadId: existingCursor.activeThreadId }
          : {}),
        ...(!isActive && existingCursor.threadSequence !== undefined
          ? { threadSequence: existingCursor.threadSequence }
          : {}),
        ...(nextThreadSequences !== undefined && Object.keys(nextThreadSequences).length > 0
          ? { threadSequences: nextThreadSequences }
          : {}),
      },
    },
  });
  refreshLaunchHintForEnvironment(environmentId);
}

function makeStoredServerConfigEncoder() {
  const encodedProviders = new WeakMap<ServerProviders[number], EncodedProviders[number]>();
  const encodeProviders = Effect.fnUntraced(function* (providersList: ServerProviders) {
    const providers = new Array<EncodedProviders[number]>(providersList.length);
    const uncached: Array<{ readonly index: number; readonly provider: ServerProviders[number] }> =
      [];
    for (let index = 0; index < providersList.length; index += 1) {
      const provider = providersList[index]!;
      const encoded = encodedProviders.get(provider);
      if (encoded === undefined) {
        uncached.push({ index, provider });
      } else {
        providers[index] = encoded;
      }
    }
    if (uncached.length > 0) {
      yield* yieldToScrollIdle;
      const batch = yield* encodeProvider(uncached.map((entry) => entry.provider));
      for (let i = 0; i < uncached.length; i += 1) {
        const encoded = batch[i]!;
        encodedProviders.set(uncached[i]!.provider, encoded);
        providers[uncached[i]!.index] = encoded;
      }
    }
    return providers;
  });
  return {
    encodeConfig: Effect.fnUntraced(function* (stored: typeof StoredServerConfig.Type) {
      const providers = yield* encodeProviders(stored.config.providers);
      return yield* encodeServerConfigEnvelope({
        ...stored,
        config: { ...stored.config, providers },
      });
    }),
  };
}

type CacheOperation = Persistence.ConnectionPersistenceError["operation"];

function persistenceError(operation: CacheOperation, cause: unknown) {
  return new Persistence.ConnectionPersistenceError({
    operation,
    message: `Could not ${operation.replaceAll("-", " ")}: ${String(cause)}`,
  });
}

function mapDatabaseError(operation: CacheOperation) {
  return (error: MobileDatabase.MobileDatabaseError) => persistenceError(operation, error);
}

function loadDecodedCache<A, B, E>(input: {
  readonly database: MobileDatabase.MobileDatabase["Service"];
  readonly environmentId: EnvironmentId;
  readonly kind: MobileDatabase.ClientCacheKind;
  readonly cacheKey: string;
  readonly operation: CacheOperation;
  readonly decode: (raw: string) => Effect.Effect<A, E>;
  readonly select: (value: A) => Option.Option<B>;
}): Effect.Effect<Option.Option<B>, Persistence.ConnectionPersistenceError> {
  return input.database.loadCache(input.environmentId, input.kind, input.cacheKey).pipe(
    Effect.mapError(mapDatabaseError(input.operation)),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed(Option.none<B>()),
        onSome: (raw) =>
          input.decode(raw).pipe(
            Effect.map(input.select),
            Effect.catch((cause) =>
              Effect.logWarning("Discarding corrupt mobile client cache record.", {
                environmentId: input.environmentId,
                kind: input.kind,
                cacheKey: input.cacheKey,
                cause: String(cause),
              }).pipe(
                Effect.andThen(
                  input.database
                    .removeCache(input.environmentId, input.kind, input.cacheKey)
                    .pipe(Effect.ignore),
                ),
                Effect.as(Option.none<B>()),
              ),
            ),
          ),
      }),
    ),
  );
}

const makeInternal = Effect.fn("MobileEnvironmentCacheStore.make")(function* (
  compress: (text: string) => Promise<string | Uint8Array> = compressText,
) {
  const database = yield* MobileDatabase.MobileDatabase;
  attachProjectFaviconDatabase(database);
  const encodeStoredShellSnapshot = makeStoredShellSnapshotEncoder({
    yieldToHost: yieldToScrollIdle,
  });
  const serverConfigEncoder = makeStoredServerConfigEncoder();
  const serverConfigReuse = makeServerConfigReuse();
  const encodeThreadText = makeStoredThreadSnapshotEncoder({
    format: "compact",
    yieldToHost: yieldToScrollIdle,
  });
  const packThread = (text: string) =>
    Effect.tryPromise({
      try: () => compress(text),
      catch: (cause) => persistenceError("save-thread", cause),
    });
  const encodeStoredThreadSnapshot = (stored: Parameters<typeof encodeThreadText>[0]) =>
    encodeThreadText(stored).pipe(
      Effect.flatMap((text) => Effect.transposeOption(Option.map(text, packThread))),
    );
  const threadWriteOrder = makeThreadCacheWriteOrder();

  let faviconHydrateScheduled = false;

  const cacheStore = Persistence.EnvironmentCacheStore.of({
    loadShell: Effect.fn("MobileEnvironmentCache.loadShell")((environmentId) => {
      // ProjectFavicon reads cached icons via peekProjectFaviconDataUrlSync; defer full async
      // SQLite hydration until post-live idle so it never contends with initial sync.
      if (!faviconHydrateScheduled) {
        faviconHydrateScheduled = true;
        onPostLaunchIdleReady(() => {
          void projectFaviconDatabaseCache.hydrate().catch(() => undefined);
        });
      }
      return loadDecodedCache({
        database,
        environmentId,
        kind: "shell",
        cacheKey: "snapshot",
        operation: "load-shell",
        decode: decodeStoredShellSnapshot,
        select: (stored) =>
          stored.environmentId === environmentId
            ? Option.some(
                stored.origin === undefined
                  ? stored.snapshot
                  : { ...stored.snapshot, origin: stored.origin },
              )
            : Option.none(),
      });
    }),
    saveShell: Effect.fn("MobileEnvironmentCache.saveShell")(
      function* (environmentId, snapshot, origin) {
        yield* waitUntilScrollIdle;
        const payload = yield* encodeStoredShellSnapshot({
          schemaVersion: ORCHESTRATION_CACHE_SCHEMA_VERSION,
          environmentId,
          snapshot,
          ...(origin === undefined ? {} : { origin }),
        }).pipe(Effect.mapError((cause) => persistenceError("save-shell", cause)));
        yield* waitUntilScrollIdle;
        yield* database
          .saveCache(
            environmentId,
            "shell",
            "snapshot",
            ORCHESTRATION_CACHE_SCHEMA_VERSION,
            payload,
          )
          .pipe(Effect.mapError(mapDatabaseError("save-shell")));
        const existingCursor = readBootSnapshotSync()?.syncCursors?.[environmentId];
        if (origin !== undefined) {
          const nextIdentities = existingCursor?.knownProjectIdentities;
          updateBootSnapshot({
            syncCursors: {
              [environmentId]: {
                ...existingCursor,
                shellSequence: snapshot.snapshotSequence,
                origin,
                ...(nextIdentities !== undefined ? { knownProjectIdentities: nextIdentities } : {}),
              },
            },
          });
        } else {
          // Never carry an older origin forward onto an origin-less shell save.
          const {
            origin: _origin,
            knownProjectIdentities: _knownProjectIdentities,
            ...restCursor
          } = existingCursor ?? {};
          updateBootSnapshot({
            syncCursors: {
              [environmentId]: {
                ...restCursor,
                shellSequence: snapshot.snapshotSequence,
              },
            },
          });
        }
        refreshLaunchHintForEnvironment(environmentId);
      },
    ),
    loadThread: Effect.fn("MobileEnvironmentCache.loadThread")((environmentId, threadId) =>
      loadDecodedCache({
        database,
        environmentId,
        kind: "thread",
        cacheKey: threadId,
        operation: "load-thread",
        decode: decodeStoredThreadSnapshot,
        select: (stored) =>
          stored.environmentId === environmentId && stored.threadId === threadId
            ? Option.some(stored.snapshot)
            : Option.none(),
      }),
    ),
    saveThread: Effect.fn("MobileEnvironmentCache.saveThread")(function* (environmentId, snapshot) {
      const threadId = snapshot.projection.thread.id;
      yield* threadWriteOrder.save(environmentId, threadId, (isLatest) =>
        Effect.gen(function* () {
          yield* waitUntilScrollIdle;
          if (!isLatest()) return;
          const payload = yield* encodeStoredThreadSnapshot({
            environmentId,
            threadId,
            snapshot,
          }).pipe(Effect.mapError((cause) => persistenceError("save-thread", cause)));
          if (!isLatest()) return;
          yield* waitUntilScrollIdle;
          if (!isLatest()) return;
          // An older copy of a thread now too large to keep would paint stale on reopen.
          yield* Option.match(payload, {
            onNone: () => database.removeCache(environmentId, "thread", threadId),
            onSome: (encoded) =>
              database.saveCache(
                environmentId,
                "thread",
                threadId,
                COMPACT_THREAD_CACHE_SCHEMA_VERSION,
                encoded,
              ),
          }).pipe(Effect.mapError(mapDatabaseError("save-thread")));
          if (Option.isNone(payload)) {
            clearBootThreadCursor(environmentId, threadId);
            return;
          }
          const existingCursor = readBootSnapshotSync()?.syncCursors?.[environmentId];
          updateBootSnapshot({
            syncCursors: {
              [environmentId]: {
                ...existingCursor,
                activeThreadId: threadId,
                threadSequence: snapshot.snapshotSequence,
                threadSequences: mergeBoundedThreadSequences(
                  existingCursor?.threadSequences,
                  threadId,
                  snapshot.snapshotSequence,
                ),
              },
            },
          });
          refreshLaunchHintForEnvironment(environmentId);
        }),
      );
    }),
    saveThreadIfNewer: Effect.fn("MobileEnvironmentCache.saveThreadIfNewer")(
      function* (environmentId, snapshot, wanted) {
        const threadId = snapshot.projection.thread.id;
        yield* waitUntilScrollIdle;
        if (!wanted()) return false;
        const payload = yield* encodeStoredThreadSnapshot({
          environmentId,
          threadId,
          snapshot,
        }).pipe(Effect.mapError((cause) => persistenceError("save-thread", cause)));
        if (Option.isNone(payload)) return false;
        const stored = yield* database
          .loadCache(environmentId, "thread", threadId)
          .pipe(Effect.mapError(mapDatabaseError("save-thread")));
        // This app is the store's only writer, and `wanted` rules out its own readers.
        if (!wanted() || !storedThreadIsOlderThan(Option.getOrUndefined(stored), snapshot))
          return false;
        yield* database
          .saveCache(
            environmentId,
            "thread",
            threadId,
            COMPACT_THREAD_CACHE_SCHEMA_VERSION,
            payload.value,
          )
          .pipe(Effect.mapError(mapDatabaseError("save-thread")));
        return true;
      },
    ),
    removeThread: Effect.fn("MobileEnvironmentCache.removeThread")((environmentId, threadId) => {
      threadWriteOrder.removeThread(environmentId, threadId);
      clearBootThreadCursor(environmentId, threadId);
      return database
        .removeCache(environmentId, "thread", threadId)
        .pipe(Effect.mapError(mapDatabaseError("remove-thread")));
    }),
    loadServerConfig: Effect.fn("MobileEnvironmentCache.loadServerConfig")((environmentId) =>
      loadDecodedCache({
        database,
        environmentId,
        kind: "server-config",
        cacheKey: "config",
        operation: "load-server-config",
        decode: (raw) =>
          serverConfigReuse.load(environmentId, raw, (text) =>
            decodeStoredServerConfig(text).pipe(
              Effect.map((stored) =>
                stored.environmentId === environmentId ? Option.some(stored.config) : Option.none(),
              ),
            ),
          ),
        select: (config) => config,
      }),
    ),
    saveServerConfig: Effect.fn("MobileEnvironmentCache.saveServerConfig")(
      function* (environmentId, config) {
        yield* waitUntilScrollIdle;
        const payload = yield* serverConfigEncoder
          .encodeConfig({
            schemaVersion: SERVER_CONFIG_CACHE_SCHEMA_VERSION,
            environmentId,
            config,
          })
          .pipe(Effect.mapError((cause) => persistenceError("save-server-config", cause)));
        yield* waitUntilScrollIdle;
        yield* database
          .saveCache(
            environmentId,
            "server-config",
            "config",
            SERVER_CONFIG_CACHE_SCHEMA_VERSION,
            payload,
          )
          .pipe(Effect.mapError(mapDatabaseError("save-server-config")));
        serverConfigReuse.forget(environmentId);
      },
    ),
    loadVcsRefs: Effect.fn("MobileEnvironmentCache.loadVcsRefs")((environmentId, cwd) =>
      loadDecodedCache({
        database,
        environmentId,
        kind: "vcs-refs",
        cacheKey: cwd,
        operation: "load-vcs-refs",
        decode: decodeStoredVcsRefs,
        select: (stored) =>
          stored.environmentId === environmentId && stored.cwd === cwd
            ? Option.some(stored.refs)
            : Option.none(),
      }),
    ),
    saveVcsRefs: Effect.fn("MobileEnvironmentCache.saveVcsRefs")(
      function* (environmentId, cwd, refs) {
        yield* waitUntilScrollIdle;
        const payload = yield* encodeStoredVcsRefs({
          schemaVersion: VCS_REFS_CACHE_SCHEMA_VERSION,
          environmentId,
          cwd,
          refs,
        }).pipe(Effect.mapError((cause) => persistenceError("save-vcs-refs", cause)));
        yield* waitUntilScrollIdle;
        yield* database
          .saveCache(environmentId, "vcs-refs", cwd, VCS_REFS_CACHE_SCHEMA_VERSION, payload)
          .pipe(Effect.mapError(mapDatabaseError("save-vcs-refs")));
      },
    ),
    removeVcsRefs: Effect.fn("MobileEnvironmentCache.removeVcsRefs")((environmentId, cwd) =>
      database
        .removeCache(environmentId, "vcs-refs", cwd)
        .pipe(Effect.mapError(mapDatabaseError("remove-vcs-refs"))),
    ),
    clearVcsRefs: Effect.fn("MobileEnvironmentCache.clearVcsRefs")((environmentId) =>
      database
        .clearCacheKind(environmentId, "vcs-refs")
        .pipe(Effect.mapError(mapDatabaseError("clear-vcs-refs"))),
    ),
    clear: Effect.fn("MobileEnvironmentCache.clear")((environmentId) => {
      threadWriteOrder.clearEnvironment(environmentId);
      clearBootSnapshotEnvironment(environmentId);
      forgetEnvironmentLaunchHint(environmentId);
      serverConfigReuse.forget(environmentId);
      return Effect.promise(() => projectFaviconDatabaseCache.clearEnvironment(environmentId)).pipe(
        Effect.andThen(database.clearEnvironmentCache(environmentId)),
        Effect.mapError(mapDatabaseError("clear-environment")),
      );
    }),
  });

  return cacheStore;
});

export const make = makeInternal;

export const layer = Layer.effect(Persistence.EnvironmentCacheStore, makeInternal());
