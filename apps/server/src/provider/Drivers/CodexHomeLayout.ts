import * as NodeFSP from "node:fs/promises";

import { ProviderDriverKind } from "@drgloo/contracts/providerInstance";
import type { CodexSettings } from "@drgloo/contracts/settings";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as PlatformError from "effect/PlatformError";

import { expandHomePath } from "@drgloo/provider-core/server/pathExpansion";
import * as HostProcess from "@drgloo/shared/HostProcess";

export interface CodexHomeLayout {
  readonly mode: "direct" | "authOverlay";
  readonly sharedHomePath: string;
  readonly effectiveHomePath: string | undefined;
  readonly continuationKey: string;
}

const KNOWN_SHARED_DIRECTORIES = [
  "sessions",
  "archived_sessions",
  "sqlite",
  "shell_snapshots",
  "worktrees",
  "skills",
  "plugins",
  "cache",
  "logs",
  "mcp-oauth-locks",
  "thread-writer-locks",
] as const;
const KNOWN_SHARED_DIRECTORY_NAMES: ReadonlySet<string> = new Set(KNOWN_SHARED_DIRECTORIES);

// auth.lock guards the shadow home's private auth.json. Codex sends installation_id with the
// account's runtime auth, and the cloud config cache holds that account's workspace policy.
const PRIVATE_ENTRY_NAMES = new Set([
  "auth.json",
  "auth.lock",
  "models_cache.json",
  "installation_id",
  "cloud-config-bundle-cache.json",
]);
// Credential copies such as auth.json.bak or auth-work.json; author.json stays shared.
const AUTH_LIKE_ENTRY_NAME = /^auth(?:$|[._-])/i;
// Codex writes originator-partitioned catalogs as models_cache.<originator>.json.
const PARTITIONED_MODELS_CACHE_PATTERN = /^models_cache\.[^.]+\.json$/;

function isPrivateEntryName(entryName: string): boolean {
  return (
    PRIVATE_ENTRY_NAMES.has(entryName) ||
    AUTH_LIKE_ENTRY_NAME.test(entryName) ||
    PARTITIONED_MODELS_CACHE_PATTERN.test(entryName)
  );
}

const SHADOW_CONFLICTS_DIRECTORY = ".tempo-shadow-conflicts";
// Finder maintains metadata separately for each directory, including shadow homes.
const SHADOW_LOCAL_ENTRY_NAMES = new Set([
  "log",
  "memories",
  "tmp",
  ".DS_Store",
  SHADOW_CONFLICTS_DIRECTORY,
]);
// Shadow homes may create local runtime locks first; replace them with shared links because they guard shared state.
const REPLACEABLE_SHARED_RUNTIME_ENTRIES = new Set([
  "mcp-oauth-locks",
  "thread-writer-locks",
  ".sqlite-maintenance.lock",
]);

// Windows SQLite names -wal/-shm after the path it opens, so a linked database gets a second WAL.
// Shadow homes open the shared databases in place through CODEX_SQLITE_HOME instead.
const SQLITE_FILE_NAME = /\.sqlite(?:-wal|-shm|-journal)?$/i;

function resolveHomePath(path: Path.Path, home: string, value: string | undefined): string {
  const expanded =
    value && value.trim().length > 0 ? expandHomePath(value, home) : path.join(home, ".codex");
  return path.resolve(expanded);
}

export const resolveCodexHomeLayout = Effect.fn("resolveCodexHomeLayout")(function* (
  config: CodexSettings,
): Effect.fn.Return<CodexHomeLayout, never, Path.Path> {
  const path = yield* Path.Path;
  const home = yield* HostProcess.HomeDirectory;
  const sharedHomePath = resolveHomePath(path, home, config.homePath);
  const shadowHomePath = config.shadowHomePath.trim();
  if (shadowHomePath.length === 0) {
    return {
      mode: "direct",
      sharedHomePath,
      effectiveHomePath: config.homePath.trim().length > 0 ? sharedHomePath : undefined,
      continuationKey: `codex:home:${sharedHomePath}`,
    };
  }

  const effectiveHomePath = path.resolve(expandHomePath(shadowHomePath, home));
  return {
    mode: "authOverlay",
    sharedHomePath,
    effectiveHomePath,
    continuationKey: `codex:home:${sharedHomePath}`,
  };
});

export function withSharedCodexSqliteHome(
  layout: CodexHomeLayout,
  environment: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  if (layout.mode !== "authOverlay") return environment;
  if (environment.CODEX_SQLITE_HOME?.trim()) return environment;
  return { ...environment, CODEX_SQLITE_HOME: layout.sharedHomePath };
}

// Codex accepts bundled plugins only from this path under CODEX_HOME. The shared
// config names the original home, so shadow homes must override it through their .tmp link.
const BUNDLED_MARKETPLACE = "openai-bundled";

const quoteCliArg = (value: string) => `"${value.replace(/["\\$`]/g, "\\$&")}"`;

export function codexHomeLaunchArgs(path: Path.Path, layout: CodexHomeLayout, launchArgs: string) {
  const homePath = layout.effectiveHomePath;
  if (layout.mode !== "authOverlay" || homePath === undefined) return launchArgs;
  const source = path.join(homePath, ".tmp", "bundled-marketplaces", BUNDLED_MARKETPLACE);
  const setting = `marketplaces.${BUNDLED_MARKETPLACE}.source=${JSON.stringify(source)}`;
  const override = `-c ${quoteCliArg(setting)}`;
  // User launch args come last so an explicit source still wins.
  return launchArgs.length > 0 ? `${override} ${launchArgs}` : override;
}

export function withCodexSqliteHome(
  layout: CodexHomeLayout,
  environment: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  // A root sqlite_home in the shared config.toml still wins over this, for every instance alike.
  if (layout.mode !== "authOverlay" || environment.CODEX_SQLITE_HOME?.trim()) return environment;
  return { ...environment, CODEX_SQLITE_HOME: layout.sharedHomePath };
}

const CodexShadowHomeContext = {
  sharedHomePath: Schema.String,
  effectiveHomePath: Schema.String,
};

export class CodexShadowHomeFileSystemError extends Schema.TaggedError<CodexShadowHomeFileSystemError>()(
  "CodexShadowHomeFileSystemError",
  {
    ...CodexShadowHomeContext,
    operation: Schema.Literals([
      "readLink",
      "makeDirectory",
      "readDirectory",
      "remove",
      "rename",
      "symlink",
    ]),
    path: Schema.String,
    targetPath: Schema.optional(Schema.String),
    entryName: Schema.optional(Schema.String),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    const target = this.targetPath === undefined ? "" : ` to '${this.targetPath}'`;
    return `Codex shadow home filesystem operation '${this.operation}' failed for '${this.path}'${target}.`;
  }
}

export class CodexShadowHomePathConflictError extends Schema.TaggedError<CodexShadowHomePathConflictError>()(
  "CodexShadowHomePathConflictError",
  CodexShadowHomeContext,
) {
  override get message(): string {
    return `Codex shadow home path '${this.effectiveHomePath}' must be different from the shared home path '${this.sharedHomePath}'.`;
  }
}

export class CodexShadowHomePrivateEntrySymlinkError extends Schema.TaggedError<CodexShadowHomePrivateEntrySymlinkError>()(
  "CodexShadowHomePrivateEntrySymlinkError",
  {
    ...CodexShadowHomeContext,
    entryName: Schema.String,
    path: Schema.String,
  },
) {
  override get message(): string {
    return `Codex shadow home private entry '${this.entryName}' at '${this.path}' must be a real file, not a symlink.`;
  }
}

export const CodexShadowHomeError = Schema.Union([
  CodexShadowHomeFileSystemError,
  CodexShadowHomePathConflictError,
  CodexShadowHomePrivateEntrySymlinkError,
]);
export type CodexShadowHomeError = typeof CodexShadowHomeError.Type;

type LinkState =
  | {
      readonly _tag: "Missing";
    }
  | {
      readonly _tag: "NotSymlink";
    }
  | {
      readonly _tag: "Symlink";
      readonly target: string;
    };

function isNotSymlinkError(error: PlatformError.PlatformError): boolean {
  const cause = error.reason.cause;
  return (
    error.reason._tag === "Unknown" &&
    typeof cause === "object" &&
    cause !== null &&
    "code" in cause &&
    cause.code === "EINVAL"
  );
}

const readLinkState = Effect.fn("CodexHomeLayout.readLinkState")(function* (input: {
  readonly fileSystem: FileSystem.FileSystem;
  readonly sharedHomePath: string;
  readonly effectiveHomePath: string;
  readonly entryName: string;
  readonly linkPath: string;
}): Effect.fn.Return<LinkState, CodexShadowHomeError> {
  return yield* input.fileSystem.readLink(input.linkPath).pipe(
    Effect.map((target): LinkState => ({ _tag: "Symlink", target })),
    Effect.catchTags({
      PlatformError: (cause) => {
        if (cause.reason._tag === "NotFound") {
          return Effect.succeed<LinkState>({ _tag: "Missing" });
        }
        if (isNotSymlinkError(cause)) {
          return Effect.succeed<LinkState>({ _tag: "NotSymlink" });
        }
        return new CodexShadowHomeFileSystemError({
          sharedHomePath: input.sharedHomePath,
          effectiveHomePath: input.effectiveHomePath,
          operation: "readLink",
          path: input.linkPath,
          entryName: input.entryName,
          cause,
        });
      },
    }),
  );
});

const removeSymlinkedEntry = Effect.fn("CodexHomeLayout.removeSymlinkedEntry")(function* (input: {
  readonly fileSystem: FileSystem.FileSystem;
  readonly sharedHomePath: string;
  readonly effectiveHomePath: string;
  readonly entryName: string;
}): Effect.fn.Return<void, CodexShadowHomeError, Path.Path> {
  const path = yield* Path.Path;
  const privatePath = path.join(input.effectiveHomePath, input.entryName);
  const state = yield* readLinkState({
    ...input,
    linkPath: privatePath,
  });
  if (state._tag === "Symlink") {
    yield* input.fileSystem.remove(privatePath).pipe(
      Effect.catchTags({
        PlatformError: (cause) =>
          new CodexShadowHomeFileSystemError({
            sharedHomePath: input.sharedHomePath,
            effectiveHomePath: input.effectiveHomePath,
            operation: "remove",
            path: privatePath,
            entryName: input.entryName,
            cause,
          }),
      }),
    );
  }
});

// Codex now opens the shared databases, so a shadow file is either a stale link or data no
// process reads. Move real files, sidecars with them, into the backup folder rather than delete
// them: a stale WAL may hold this account's last writes, which a user can still recover.
const retireShadowSqliteFile = Effect.fn("CodexHomeLayout.retireShadowSqliteFile")(
  function* (input: {
    readonly fileSystem: FileSystem.FileSystem;
    readonly sharedHomePath: string;
    readonly effectiveHomePath: string;
    readonly entryName: string;
    readonly backupDirectory: Effect.Effect<string, CodexShadowHomeError>;
  }): Effect.fn.Return<void, CodexShadowHomeError, Path.Path> {
    const path = yield* Path.Path;
    const shadowPath = path.join(input.effectiveHomePath, input.entryName);
    const state = yield* readLinkState({ ...input, linkPath: shadowPath });
    if (state._tag === "Missing") return;
    if (state._tag === "Symlink") return yield* removeSymlinkedEntry(input);

    const backupPath = path.join(yield* input.backupDirectory, input.entryName);
    yield* input.fileSystem.rename(shadowPath, backupPath).pipe(
      Effect.andThen(
        Effect.logWarning(
          "Moved an unused Codex shadow home database file aside; Codex uses the shared databases.",
          { path: shadowPath, backupPath },
        ),
      ),
      Effect.catchTags({
        PlatformError: (cause) =>
          Effect.logWarning("Could not move an unused Codex shadow home database file aside.", {
            path: shadowPath,
            cause,
          }),
      }),
    );
  },
);

// One folder per setup run, made only when a conflict needs it.
const makeConflictBackupDirectory = Effect.fn("CodexHomeLayout.makeConflictBackupDirectory")(
  function* (input: {
    readonly fileSystem: FileSystem.FileSystem;
    readonly sharedHomePath: string;
    readonly effectiveHomePath: string;
  }): Effect.fn.Return<string, CodexShadowHomeError, Path.Path> {
    const path = yield* Path.Path;
    const conflictsPath = path.join(input.effectiveHomePath, SHADOW_CONFLICTS_DIRECTORY);
    const timestamp = DateTime.formatIso(yield* DateTime.now).replace(/[:.]/g, "-");
    return yield* input.fileSystem.makeDirectory(conflictsPath, { recursive: true }).pipe(
      Effect.andThen(
        input.fileSystem.makeTempDirectory({ directory: conflictsPath, prefix: `${timestamp}-` }),
      ),
      Effect.catchTags({
        PlatformError: (cause) =>
          new CodexShadowHomeFileSystemError({
            sharedHomePath: input.sharedHomePath,
            effectiveHomePath: input.effectiveHomePath,
            operation: "makeDirectory",
            path: conflictsPath,
            cause,
          }),
      }),
    );
  },
);

type ShadowCopyInput = {
  readonly fileSystem: FileSystem.FileSystem;
  readonly sharedHomePath: string;
  readonly effectiveHomePath: string;
  readonly entryName: string;
  readonly linkPath: string;
  readonly createLink: Effect.Effect<void, CodexShadowHomeFileSystemError>;
  readonly backupDirectory: Effect.Effect<string, CodexShadowHomeError>;
};

function hasSameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

const readRegularFile = (fileSystem: FileSystem.FileSystem, filePath: string) =>
  fileSystem.stat(filePath).pipe(
    Effect.flatMap((info) =>
      info.type === "File" ? fileSystem.readFile(filePath).pipe(Effect.asSome) : Effect.succeedNone,
    ),
    Effect.orElseSucceed(() => Option.none<Uint8Array>()),
  );

type SavedShadowCopy = { readonly backupPath: string | undefined };

// A copy equal to the shared file, or to one already backed up, needs no new backup folder.
const findSavedShadowCopy = Effect.fn("CodexHomeLayout.findSavedShadowCopy")(function* (
  input: ShadowCopyInput,
  heldPath: string,
): Effect.fn.Return<SavedShadowCopy | undefined, never, Path.Path> {
  const path = yield* Path.Path;
  const contents = yield* readRegularFile(input.fileSystem, heldPath);
  if (Option.isNone(contents)) return undefined;
  const isEqualTo = (filePath: string) =>
    readRegularFile(input.fileSystem, filePath).pipe(
      Effect.map((other) => Option.isSome(other) && hasSameBytes(other.value, contents.value)),
    );

  if (yield* isEqualTo(path.join(input.sharedHomePath, input.entryName))) {
    return { backupPath: undefined };
  }
  const conflictsPath = path.join(input.effectiveHomePath, SHADOW_CONFLICTS_DIRECTORY);
  const backupRuns = yield* input.fileSystem
    .readDirectory(conflictsPath)
    .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
  for (const backupRun of backupRuns) {
    const backupPath = path.join(conflictsPath, backupRun, input.entryName);
    if (yield* isEqualTo(backupPath)) return { backupPath };
  }
  return undefined;
});

const renameShadowCopy = (input: ShadowCopyInput, fromPath: string, toPath: string) =>
  input.fileSystem.rename(fromPath, toPath).pipe(
    Effect.catchTags({
      PlatformError: (cause) =>
        new CodexShadowHomeFileSystemError({
          sharedHomePath: input.sharedHomePath,
          effectiveHomePath: input.effectiveHomePath,
          operation: "rename",
          path: fromPath,
          targetPath: toPath,
          entryName: input.entryName,
          cause,
        }),
    }),
  );

// Holds the copy at a temporary name first, so a newer one Codex renames into place meanwhile
// is never removed, and the copy keeps its file mode if it has to come back.
const moveShadowCopy = (input: ShadowCopyInput, toPath: string) =>
  input.fileSystem.rename(input.linkPath, toPath).pipe(
    Effect.as(true),
    Effect.catchTags({
      PlatformError: (cause) =>
        Effect.logWarning(
          "Could not move a Codex shadow home entry aside; it stays local until a later setup.",
          { path: input.linkPath, cause },
        ).pipe(Effect.as(false)),
    }),
  );

// A failed restore fails setup: the copy is then only at its temporary or backup path.
const linkOrRestoreShadowCopy = (input: ShadowCopyInput, heldPath: string) =>
  input.createLink.pipe(
    Effect.as(true),
    Effect.catchTags({
      CodexShadowHomeFileSystemError: (linkError) =>
        renameShadowCopy(input, heldPath, input.linkPath).pipe(
          Effect.andThen(
            Effect.logWarning(
              "Could not link a Codex shadow home entry; it stays local until a later setup.",
              { path: input.linkPath, cause: linkError },
            ),
          ),
          Effect.as(false),
        ),
    }),
  );

const moveHeldCopyToBackup = Effect.fn("CodexHomeLayout.moveHeldCopyToBackup")(function* (
  input: ShadowCopyInput,
  heldPath: string,
): Effect.fn.Return<void, CodexShadowHomeError, Path.Path> {
  const path = yield* Path.Path;
  const restoreHeldCopy = renameShadowCopy(input, heldPath, input.linkPath);
  const backupDirectory = yield* input.backupDirectory.pipe(Effect.tapError(() => restoreHeldCopy));
  const backupPath = path.join(backupDirectory, input.entryName);
  yield* renameShadowCopy(input, heldPath, backupPath).pipe(Effect.tapError(() => restoreHeldCopy));
  if (!(yield* linkOrRestoreShadowCopy(input, backupPath))) return;
  yield* Effect.logWarning(
    "Moved a Codex shadow home entry aside so the shared entry could be linked.",
    { path: input.linkPath, backupPath },
  );
});

// Codex replaces a linked file by renaming over it and creates new entries in each home, so a
// shadow copy of a shared entry is expected. Keep a differing copy as a backup instead of failing.
const replaceShadowCopyWithLink = Effect.fn("CodexHomeLayout.replaceShadowCopyWithLink")(function* (
  input: ShadowCopyInput,
): Effect.fn.Return<void, CodexShadowHomeError, Path.Path> {
  const path = yield* Path.Path;
  const suffix = (yield* Random.nextIntBetween(0, 2 ** 31)).toString(36);
  const heldPath = path.join(input.effectiveHomePath, `.${input.entryName}.tempo-relink-${suffix}`);
  if (!(yield* moveShadowCopy(input, heldPath))) return;

  const savedCopy = yield* findSavedShadowCopy(input, heldPath);
  if (savedCopy === undefined) return yield* moveHeldCopyToBackup(input, heldPath);
  if (!(yield* linkOrRestoreShadowCopy(input, heldPath))) return;
  yield* input.fileSystem.remove(heldPath).pipe(
    Effect.catchTags({
      PlatformError: (cause) =>
        Effect.logWarning("Could not remove a replaced Codex shadow home copy.", {
          path: heldPath,
          cause,
        }),
    }),
  );
  if (savedCopy.backupPath === undefined) return;
  yield* Effect.logWarning(
    "Linked the shared Codex entry over a shadow home copy that was already backed up.",
    { path: input.linkPath, backupPath: savedCopy.backupPath },
  );
});

const ensureSymlink = Effect.fn("CodexHomeLayout.ensureSymlink")(function* (input: {
  readonly fileSystem: FileSystem.FileSystem;
  readonly sharedHomePath: string;
  readonly effectiveHomePath: string;
  readonly entryName: string;
  readonly backupDirectory: Effect.Effect<string, CodexShadowHomeError>;
}): Effect.fn.Return<void, CodexShadowHomeError, Path.Path> {
  const path = yield* Path.Path;
  const target = path.join(input.sharedHomePath, input.entryName);
  const link = path.join(input.effectiveHomePath, input.entryName);
  const state = yield* readLinkState({
    ...input,
    linkPath: link,
  });

  const createLink = input.fileSystem.symlink(target, link).pipe(
    Effect.catchTags({
      PlatformError: (cause) =>
        new CodexShadowHomeFileSystemError({
          sharedHomePath: input.sharedHomePath,
          effectiveHomePath: input.effectiveHomePath,
          operation: "symlink",
          path: link,
          targetPath: target,
          entryName: input.entryName,
          cause,
        }),
    }),
    // Windows refuses symlinks without Developer Mode, but a junction needs no privilege.
    // Junctions only link directories on local volumes, so they are only a fallback.
    Effect.catch((error) =>
      Effect.gen(function* () {
        const isDirectory =
          (yield* HostProcess.isWindows) &&
          (yield* input.fileSystem.stat(target).pipe(
            Effect.map((info) => info.type === "Directory"),
            Effect.orElseSucceed(() => false),
          ));
        if (!isDirectory) return yield* error;
        return yield* Effect.tryPromise({
          try: () => NodeFSP.symlink(target, link, "junction"),
          catch: () => error,
        });
      }),
    ),
  );

  if (state._tag === "NotSymlink") {
    if (!REPLACEABLE_SHARED_RUNTIME_ENTRIES.has(input.entryName)) {
      return yield* replaceShadowCopyWithLink({ ...input, linkPath: link, createLink });
    }

    if (input.entryName === "thread-writer-locks") {
      const lockNames = yield* input.fileSystem.readDirectory(link).pipe(
        Effect.catchTags({
          PlatformError: (cause) =>
            new CodexShadowHomeFileSystemError({
              sharedHomePath: input.sharedHomePath,
              effectiveHomePath: input.effectiveHomePath,
              operation: "readDirectory",
              path: link,
              entryName: input.entryName,
              cause,
            }),
        }),
      );
      // Codex deletes a thread lock on release, so one that is left may still guard a live
      // writer. Keep the local directory until a later setup finds none.
      if (lockNames.some((name) => name.endsWith(".lock") && name !== ".coordination.lock")) {
        return yield* Effect.logWarning(
          "Codex shadow home still has thread writer locks; it will share them on a later setup.",
          { path: link },
        );
      }
    }

    yield* input.fileSystem.remove(link, { recursive: true }).pipe(
      Effect.catchTags({
        PlatformError: (cause) =>
          new CodexShadowHomeFileSystemError({
            sharedHomePath: input.sharedHomePath,
            effectiveHomePath: input.effectiveHomePath,
            operation: "remove",
            path: link,
            entryName: input.entryName,
            cause,
          }),
      }),
    );
    return yield* createLink;
  }

  if (state._tag === "Missing") {
    return yield* createLink;
  }

  const resolvedExisting = path.resolve(path.dirname(link), state.target);
  if (resolvedExisting !== target) {
    yield* input.fileSystem.remove(link).pipe(
      Effect.catchTags({
        PlatformError: (cause) =>
          new CodexShadowHomeFileSystemError({
            sharedHomePath: input.sharedHomePath,
            effectiveHomePath: input.effectiveHomePath,
            operation: "remove",
            path: link,
            entryName: input.entryName,
            cause,
          }),
      }),
    );
    yield* createLink;
  }
});

const ensureShadowAuthIsPrivate = Effect.fn("CodexHomeLayout.ensureShadowAuthIsPrivate")(
  function* (input: {
    readonly fileSystem: FileSystem.FileSystem;
    readonly sharedHomePath: string;
    readonly effectiveHomePath: string;
  }): Effect.fn.Return<void, CodexShadowHomeError, Path.Path> {
    const path = yield* Path.Path;
    const entryName = "auth.json";
    const authPath = path.join(input.effectiveHomePath, entryName);
    const state = yield* readLinkState({
      ...input,
      entryName,
      linkPath: authPath,
    });
    if (state._tag === "Symlink") {
      return yield* new CodexShadowHomePrivateEntrySymlinkError({
        sharedHomePath: input.sharedHomePath,
        effectiveHomePath: input.effectiveHomePath,
        entryName,
        path: authPath,
      });
    }
  },
);

export const materializeCodexShadowHome = Effect.fn("materializeCodexShadowHome")(function* (
  layout: CodexHomeLayout,
  environment: NodeJS.ProcessEnv = {},
) {
  if (layout.mode !== "authOverlay") return;
  const effectiveHomePath = layout.effectiveHomePath;
  if (!effectiveHomePath) return;
  if (layout.sharedHomePath === effectiveHomePath) {
    return yield* new CodexShadowHomePathConflictError({
      sharedHomePath: layout.sharedHomePath,
      effectiveHomePath,
    });
  }

  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const makeDirectory = (directoryPath: string) =>
    fileSystem.makeDirectory(directoryPath, { recursive: true }).pipe(
      Effect.catchTags({
        PlatformError: (cause) =>
          new CodexShadowHomeFileSystemError({
            sharedHomePath: layout.sharedHomePath,
            effectiveHomePath,
            operation: "makeDirectory",
            path: directoryPath,
            cause,
          }),
      }),
    );

  yield* Effect.all(
    [
      makeDirectory(layout.sharedHomePath),
      makeDirectory(effectiveHomePath),
      ...KNOWN_SHARED_DIRECTORIES.map((directory) =>
        makeDirectory(path.join(layout.sharedHomePath, directory)),
      ),
    ],
    { concurrency: "unbounded" },
  );

  const readDirectoryEntries = (directoryPath: string) =>
    fileSystem.readDirectory(directoryPath).pipe(
      Effect.catchTags({
        PlatformError: (cause) =>
          new CodexShadowHomeFileSystemError({
            sharedHomePath: layout.sharedHomePath,
            effectiveHomePath,
            operation: "readDirectory",
            path: directoryPath,
            cause,
          }),
      }),
    );

  const [sharedEntryNames, shadowEntryNames] = yield* Effect.all(
    [readDirectoryEntries(layout.sharedHomePath), readDirectoryEntries(effectiveHomePath)],
    { concurrency: "unbounded" },
  );
  const entries = new Set<string>(KNOWN_SHARED_DIRECTORIES);
  for (const entryName of sharedEntryNames) {
    if (
      !isPrivateEntryName(entryName) &&
      !SHADOW_LOCAL_ENTRY_NAMES.has(entryName) &&
      !SQLITE_FILE_NAME.test(entryName)
    ) {
      entries.add(entryName);
    }
  }
  // auth.json fails closed below instead; the rest must stay unshared.
  const unsharedEntryNames = new Set([
    ...PRIVATE_ENTRY_NAMES,
    ...shadowEntryNames.filter(isPrivateEntryName),
  ]);
  unsharedEntryNames.delete("auth.json");

  yield* Effect.forEach(
    unsharedEntryNames,
    (entryName) =>
      removeSymlinkedEntry({
        fileSystem,
        sharedHomePath: layout.sharedHomePath,
        effectiveHomePath,
        entryName,
      }),
    { discard: true },
  );

  const backupDirectory = yield* Effect.cached(
    makeConflictBackupDirectory({
      fileSystem,
      sharedHomePath: layout.sharedHomePath,
      effectiveHomePath,
    }).pipe(Effect.provideService(Path.Path, path)),
  );
  const routesSqliteToSharedHome =
    withSharedCodexSqliteHome(layout, environment).CODEX_SQLITE_HOME === layout.sharedHomePath;
  if (routesSqliteToSharedHome) {
    yield* Effect.forEach(
      shadowEntryNames.filter((entryName) => SQLITE_FILE_NAME.test(entryName)),
      (entryName) =>
        retireShadowSqliteFile({
          fileSystem,
          sharedHomePath: layout.sharedHomePath,
          effectiveHomePath,
          entryName,
          backupDirectory,
        }),
      { discard: true },
    );
  }

  const isWindows = yield* HostProcess.isWindows;
  yield* Effect.forEach(
    entries,
    (entryName) => {
      if (isPrivateEntryName(entryName)) {
        return Effect.void;
      }
      const linked = ensureSymlink({
        fileSystem,
        sharedHomePath: layout.sharedHomePath,
        effectiveHomePath,
        entryName,
        backupDirectory,
      });
      // Without Developer Mode, Windows refuses to symlink a file, and Codex then creates its own
      // copy in the shadow home. Either way the entry stays local instead of disabling the provider.
      return isWindows && !KNOWN_SHARED_DIRECTORY_NAMES.has(entryName)
        ? linked.pipe(
            Effect.catchIf(
              (error) =>
                error._tag === "CodexShadowHomePathConflictError" ||
                (error._tag === "CodexShadowHomeFileSystemError" && error.operation === "symlink"),
              (error) =>
                Effect.logDebug("Codex shadow home entry is not shared.", {
                  entryName,
                  detail: error.message,
                }),
            ),
          )
        : linked;
    },
    { discard: true },
  );

  yield* ensureShadowAuthIsPrivate({
    fileSystem,
    sharedHomePath: layout.sharedHomePath,
    effectiveHomePath,
  });
});

/** Edits of the shared config.toml. Watches its folder, because editors often replace the file. */
export const codexSharedConfigChanges = (layout: CodexHomeLayout) =>
  Stream.unwrap(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      return fileSystem.watch(layout.sharedHomePath).pipe(
        Stream.filter((event) => path.basename(event.path) === "config.toml"),
        Stream.as(undefined),
      );
    }),
  ).pipe(Stream.ignoreCause({ log: true }));

export function codexContinuationIdentity(layout: CodexHomeLayout) {
  return {
    driverKind: ProviderDriverKind.make("codex"),
    continuationKey: layout.continuationKey,
  };
}
