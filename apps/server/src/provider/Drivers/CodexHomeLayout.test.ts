import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";

import { CodexSettings } from "@drgloo/contracts/settings";
import * as HostProcess from "@drgloo/shared/HostProcess";
import {
  CodexShadowHomePathConflictError,
  materializeCodexShadowHome,
  resolveCodexHomeLayout,
  withCodexSqliteHome,
  withSharedCodexSqliteHome,
} from "./CodexHomeLayout.ts";
import { symlinksSupported } from "@drgloo/shared/testing/symlinks";

const decodeCodexSettings = Schema.decodeSync(CodexSettings);

const makeTempDir = Effect.fn("CodexHomeLayout.test.makeTempDir")(function* (prefix: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  return yield* fileSystem.makeTempDirectoryScoped({ prefix });
});

const writeTextFile = Effect.fn("CodexHomeLayout.test.writeTextFile")(function* (
  filePath: string,
  contents: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fileSystem.makeDirectory(path.dirname(filePath), { recursive: true });
  yield* fileSystem.writeFileString(filePath, contents);
});

// Windows without Developer Mode: every symlink fails with EPERM, as Effect reports it there.
const onWindowsWithoutSymlinks = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const refusingFileSystem = FileSystem.FileSystem.of({
      ...fileSystem,
      symlink: (_target, link) =>
        Effect.fail(
          PlatformError.systemError({
            _tag: "Unknown",
            module: "FileSystem",
            method: "symlink",
            pathOrDescriptor: link,
            cause: Object.assign(new Error("EPERM: operation not permitted, symlink"), {
              code: "EPERM",
            }),
          }),
        ),
    });
    return yield* effect.pipe(
      Effect.provideService(FileSystem.FileSystem, refusingFileSystem),
      Effect.provideService(HostProcess.Platform, "win32"),
    );
  });

it.layer(NodeServices.layer)("CodexHomeLayout", (it) => {
  describe("resolveCodexHomeLayout", () => {
    it.effect("uses the shared home for continuation and the shadow home for runtime", () =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const sharedHome = yield* makeTempDir("tempo-codex-shared-");
        const shadowRoot = yield* makeTempDir("tempo-codex-shadow-root-");
        const shadowHome = path.join(shadowRoot, "shadow");

        const layout = yield* resolveCodexHomeLayout(
          decodeCodexSettings({
            homePath: sharedHome,
            shadowHomePath: shadowHome,
          }),
        );

        expect(layout).toMatchObject({
          mode: "authOverlay",
          sharedHomePath: sharedHome,
          effectiveHomePath: shadowHome,
          continuationKey: `codex:home:${sharedHome}`,
        });
      }),
    );
  });

  describe("materializeCodexShadowHome", () => {
    it.effect.skipIf(!symlinksSupported)(
      "materializes a shadow home with shared state links and private auth",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const sharedHome = yield* makeTempDir("tempo-codex-shared-");
          const shadowRoot = yield* makeTempDir("tempo-codex-shadow-root-");
          const shadowHome = path.join(shadowRoot, "shadow");

          yield* fileSystem.makeDirectory(path.join(sharedHome, "sessions"));
          yield* writeTextFile(path.join(sharedHome, "config.toml"), 'model = "gpt-5-codex"\n');
          yield* writeTextFile(
            path.join(sharedHome, "models_cache.json"),
            '{"models":["shared"]}\n',
          );
          yield* writeTextFile(path.join(sharedHome, "auth.json"), '{"shared":true}\n');
          yield* writeTextFile(path.join(sharedHome, "auth.lock"), "");
          yield* fileSystem.makeDirectory(shadowHome, { recursive: true });
          yield* writeTextFile(path.join(shadowHome, "auth.json"), '{"shadow":true}\n');
          yield* writeTextFile(path.join(shadowHome, "auth.lock"), "");
          yield* fileSystem.symlink(
            path.join(sharedHome, "models_cache.json"),
            path.join(shadowHome, "models_cache.json"),
          );

          const layout = yield* resolveCodexHomeLayout(
            decodeCodexSettings({
              homePath: sharedHome,
              shadowHomePath: shadowHome,
            }),
          );

          yield* materializeCodexShadowHome(layout);

          const sessionsTarget = yield* fileSystem.readLink(path.join(shadowHome, "sessions"));
          const configTarget = yield* fileSystem.readLink(path.join(shadowHome, "config.toml"));
          const mcpOauthLocksTarget = yield* fileSystem.readLink(
            path.join(shadowHome, "mcp-oauth-locks"),
          );
          const modelsCacheExists = yield* fileSystem.exists(
            path.join(shadowHome, "models_cache.json"),
          );
          const authLinkResult = yield* fileSystem
            .readLink(path.join(shadowHome, "auth.json"))
            .pipe(Effect.result);
          const authContents = yield* fileSystem.readFileString(path.join(shadowHome, "auth.json"));
          const authLockLinkResult = yield* fileSystem
            .readLink(path.join(shadowHome, "auth.lock"))
            .pipe(Effect.result);

          expect(sessionsTarget).toBe(path.join(sharedHome, "sessions"));
          expect(configTarget).toBe(path.join(sharedHome, "config.toml"));
          expect(mcpOauthLocksTarget).toBe(path.join(sharedHome, "mcp-oauth-locks"));
          expect(modelsCacheExists).toBe(false);
          expect(authLinkResult._tag).toBe("Failure");
          expect(authContents).toContain("shadow");
          expect(authLockLinkResult._tag).toBe("Failure");
        }),
    );

    it.effect.skipIf(!symlinksSupported)(
      "keeps auth-like entries private to each home and drops stale links to them",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const sharedHome = yield* makeTempDir("tempo-codex-shared-");
          const shadowHome = yield* makeTempDir("tempo-codex-shadow-");
          const authLikeNames = ["auth-work.json", "auth_backup.json", "auth.json.bak", "AUTH.old"];
          for (const name of authLikeNames) {
            yield* writeTextFile(path.join(sharedHome, name), `{"shared":"${name}"}\n`);
          }
          yield* writeTextFile(path.join(sharedHome, "author.json"), '{"author":true}\n');
          yield* writeTextFile(path.join(shadowHome, "auth.json"), '{"shadow":true}\n');
          yield* fileSystem.symlink(
            path.join(sharedHome, "auth.json.bak"),
            path.join(shadowHome, "auth.json.bak"),
          );
          const layout = yield* resolveCodexHomeLayout(
            decodeCodexSettings({ homePath: sharedHome, shadowHomePath: shadowHome }),
          );

          yield* materializeCodexShadowHome(layout);

          for (const name of authLikeNames) {
            const shadowEntry = yield* fileSystem
              .readLink(path.join(shadowHome, name))
              .pipe(Effect.result);
            expect({ name, tag: shadowEntry._tag }).toEqual({ name, tag: "Failure" });
            expect(yield* fileSystem.readFileString(path.join(sharedHome, name))).toBe(
              `{"shared":"${name}"}\n`,
            );
          }
          expect(yield* fileSystem.readLink(path.join(shadowHome, "author.json"))).toBe(
            path.join(sharedHome, "author.json"),
          );
        }),
    );

    it.effect.skipIf(!symlinksSupported)(
      "keeps originator-partitioned models cache files private to each home",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const sharedHome = yield* makeTempDir("tempo-codex-shared-");
          const shadowRoot = yield* makeTempDir("tempo-codex-shadow-root-");
          const shadowHome = path.join(shadowRoot, "shadow");
          const sharedDesktopCache = path.join(sharedHome, "models_cache.codex_work_desktop.json");
          const shadowDesktopCache = path.join(shadowHome, "models_cache.codex_work_desktop.json");
          const sharedWorkCache = path.join(sharedHome, "models_cache.codex_work_cca.json");
          const shadowWorkCache = path.join(shadowHome, "models_cache.codex_work_cca.json");
          const sharedOrbitCache = path.join(sharedHome, "models_cache.orbit_cca_desktop.json");
          const shadowOrbitCache = path.join(shadowHome, "models_cache.orbit_cca_desktop.json");

          yield* writeTextFile(path.join(sharedHome, "config.toml"), 'model = "gpt-5-codex"\n');
          yield* writeTextFile(sharedDesktopCache, '{"owner":"shared-desktop"}\n');
          yield* writeTextFile(shadowDesktopCache, '{"owner":"shadow-desktop"}\n');
          yield* writeTextFile(sharedWorkCache, '{"owner":"shared-work"}\n');
          yield* writeTextFile(sharedOrbitCache, '{"owner":"shared-orbit"}\n');
          yield* fileSystem.symlink(sharedWorkCache, shadowWorkCache);

          const layout = yield* resolveCodexHomeLayout(
            decodeCodexSettings({
              homePath: sharedHome,
              shadowHomePath: shadowHome,
            }),
          );

          yield* materializeCodexShadowHome(layout);
          yield* materializeCodexShadowHome(layout);

          const desktopCacheLinkResult = yield* fileSystem
            .readLink(shadowDesktopCache)
            .pipe(Effect.result);

          expect(yield* fileSystem.readFileString(sharedDesktopCache)).toBe(
            '{"owner":"shared-desktop"}\n',
          );
          expect(yield* fileSystem.readFileString(shadowDesktopCache)).toBe(
            '{"owner":"shadow-desktop"}\n',
          );
          expect(desktopCacheLinkResult._tag).toBe("Failure");
          expect(yield* fileSystem.exists(shadowWorkCache)).toBe(false);
          expect(yield* fileSystem.readFileString(sharedWorkCache)).toBe(
            '{"owner":"shared-work"}\n',
          );
          expect(yield* fileSystem.exists(shadowOrbitCache)).toBe(false);
          expect(yield* fileSystem.readLink(path.join(shadowHome, "config.toml"))).toBe(
            path.join(sharedHome, "config.toml"),
          );
        }),
    );

    it.effect.skipIf(!symlinksSupported)(
      "keeps SQLite databases out of the shadow home and routes Codex to the shared ones",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const sharedHome = yield* makeTempDir("tempo-codex-shared-");
          const shadowHome = yield* makeTempDir("tempo-codex-shadow-");
          const sharedDatabase = path.join(sharedHome, "state_5.sqlite");
          yield* writeTextFile(sharedDatabase, "db");
          yield* writeTextFile(path.join(sharedHome, "state_5.sqlite-wal"), "wal");
          yield* writeTextFile(path.join(sharedHome, "queue_1.sqlite"), "queue");
          yield* writeTextFile(path.join(shadowHome, "queue_1.sqlite"), "shadow queue");
          yield* fileSystem.symlink(sharedDatabase, path.join(shadowHome, "state_5.sqlite"));
          yield* writeTextFile(path.join(shadowHome, "state_5.sqlite-wal"), "stale wal");
          const layout = yield* resolveCodexHomeLayout(
            decodeCodexSettings({ homePath: sharedHome, shadowHomePath: shadowHome }),
          );

          const shadowSqliteEntries = Effect.map(fileSystem.readDirectory(shadowHome), (names) =>
            names.filter((name) => name.includes(".sqlite")).toSorted(),
          );

          // A Codex SQLite home the user chose keeps the shadow's databases where they are.
          yield* materializeCodexShadowHome(layout, { CODEX_SQLITE_HOME: shadowHome });
          expect(yield* shadowSqliteEntries).toEqual([
            "queue_1.sqlite",
            "state_5.sqlite",
            "state_5.sqlite-wal",
          ]);

          yield* materializeCodexShadowHome(layout);

          expect(yield* shadowSqliteEntries).toEqual([]);
          const conflictsPath = path.join(shadowHome, ".tempo-shadow-conflicts");
          const [backupRun] = yield* fileSystem.readDirectory(conflictsPath);
          const backupPath = path.join(conflictsPath, backupRun!);
          expect(yield* fileSystem.readFileString(path.join(backupPath, "queue_1.sqlite"))).toBe(
            "shadow queue",
          );
          expect(
            yield* fileSystem.readFileString(path.join(backupPath, "state_5.sqlite-wal")),
          ).toBe("stale wal");
          expect(yield* fileSystem.readFileString(sharedDatabase)).toBe("db");
          expect(withSharedCodexSqliteHome(layout, { KEEP: "1" })).toEqual({
            KEEP: "1",
            CODEX_SQLITE_HOME: sharedHome,
          });
          expect(withSharedCodexSqliteHome(layout, { CODEX_SQLITE_HOME: "/chosen" })).toEqual({
            CODEX_SQLITE_HOME: "/chosen",
          });
          expect(withSharedCodexSqliteHome({ ...layout, mode: "direct" }, {})).toEqual({});
        }),
    );

    it.effect.skipIf(!symlinksSupported)(
      "replaces a Codex-created local sqlite maintenance lock with the shared lock",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const sharedHome = yield* makeTempDir("tempo-codex-shared-");
          const shadowRoot = yield* makeTempDir("tempo-codex-shadow-root-");
          const shadowHome = path.join(shadowRoot, "shadow");
          const sharedLock = path.join(sharedHome, ".sqlite-maintenance.lock");
          const shadowLock = path.join(shadowHome, ".sqlite-maintenance.lock");

          yield* writeTextFile(sharedLock, "");
          yield* writeTextFile(shadowLock, "");

          const layout = yield* resolveCodexHomeLayout(
            decodeCodexSettings({
              homePath: sharedHome,
              shadowHomePath: shadowHome,
            }),
          );

          yield* materializeCodexShadowHome(layout);

          expect(yield* fileSystem.readLink(shadowLock)).toBe(sharedLock);
        }),
    );

    // Windows SQLite names -wal/-shm after the path it opens, not the symlink target, so a
    // linked database gets a second WAL in the shadow home and two writers corrupt it.
    it.effect.skipIf(!symlinksSupported)(
      "does not give the shadow home a second path to a shared SQLite database",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const sharedHome = yield* makeTempDir("tempo-codex-shared-");
          const shadowRoot = yield* makeTempDir("tempo-codex-shadow-root-");
          const shadowHome = path.join(shadowRoot, "shadow");

          yield* writeTextFile(path.join(sharedHome, "config.toml"), 'model = "gpt-5-codex"\n');
          yield* writeTextFile(path.join(sharedHome, "state_5.sqlite"), "");
          yield* writeTextFile(path.join(sharedHome, "goals_1.sqlite"), "");
          yield* writeTextFile(path.join(sharedHome, "goals_1.sqlite-wal"), "");
          yield* writeTextFile(path.join(sharedHome, "goals_1.sqlite-shm"), "");

          const layout = yield* resolveCodexHomeLayout(
            decodeCodexSettings({
              homePath: sharedHome,
              shadowHomePath: shadowHome,
            }),
          );

          yield* materializeCodexShadowHome(layout);

          const linkedSqliteEntries: Array<string> = [];
          for (const entryName of yield* fileSystem.readDirectory(shadowHome)) {
            if (!/\.sqlite(-wal|-shm|-journal)?$/i.test(entryName)) continue;
            const link = yield* fileSystem
              .readLink(path.join(shadowHome, entryName))
              .pipe(Effect.result);
            if (link._tag === "Success") linkedSqliteEntries.push(entryName);
          }

          expect(yield* fileSystem.readLink(path.join(shadowHome, "config.toml"))).toBe(
            path.join(sharedHome, "config.toml"),
          );
          expect(linkedSqliteEntries.sort()).toEqual([]);
        }),
    );

    it.effect.skipIf(!symlinksSupported)(
      "drops old SQLite links and points the shadow at the shared databases",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const sharedHome = yield* makeTempDir("tempo-codex-shared-");
          const shadowRoot = yield* makeTempDir("tempo-codex-shadow-root-");
          const shadowHome = path.join(shadowRoot, "shadow");

          yield* writeTextFile(path.join(sharedHome, "state_5.sqlite"), "");
          yield* fileSystem.makeDirectory(shadowHome, { recursive: true });
          yield* fileSystem.symlink(
            path.join(sharedHome, "state_5.sqlite"),
            path.join(shadowHome, "state_5.sqlite"),
          );

          const layout = yield* resolveCodexHomeLayout(
            decodeCodexSettings({ homePath: sharedHome, shadowHomePath: shadowHome }),
          );
          yield* materializeCodexShadowHome(layout);

          expect(yield* fileSystem.exists(path.join(shadowHome, "state_5.sqlite"))).toBe(false);
          expect(withCodexSqliteHome(layout, {}).CODEX_SQLITE_HOME).toBe(sharedHome);
          expect(
            withCodexSqliteHome(layout, { CODEX_SQLITE_HOME: "/custom" }).CODEX_SQLITE_HOME,
          ).toBe("/custom");
          const direct = yield* resolveCodexHomeLayout(
            decodeCodexSettings({ homePath: sharedHome }),
          );
          expect(withCodexSqliteHome(direct, {}).CODEX_SQLITE_HOME).toBeUndefined();
        }),
    );

    it.effect.skipIf(!symlinksSupported)(
      "accepts Codex-created shadow-local runtime directories",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const sharedHome = yield* makeTempDir("tempo-codex-shared-");
          const shadowRoot = yield* makeTempDir("tempo-codex-shadow-root-");
          const shadowHome = path.join(shadowRoot, "shadow");

          yield* fileSystem.makeDirectory(path.join(sharedHome, "log"));
          yield* fileSystem.makeDirectory(path.join(sharedHome, "memories"));
          yield* fileSystem.makeDirectory(path.join(sharedHome, "tmp"));
          yield* writeTextFile(path.join(sharedHome, "config.toml"), 'model = "gpt-5-codex"\n');
          yield* writeTextFile(path.join(shadowHome, "auth.json"), '{"shadow":true}\n');
          yield* fileSystem.makeDirectory(path.join(shadowHome, "log"), { recursive: true });
          yield* fileSystem.makeDirectory(path.join(shadowHome, "memories"), { recursive: true });
          yield* fileSystem.makeDirectory(path.join(shadowHome, "tmp"), { recursive: true });

          const layout = yield* resolveCodexHomeLayout(
            decodeCodexSettings({
              homePath: sharedHome,
              shadowHomePath: shadowHome,
            }),
          );

          yield* materializeCodexShadowHome(layout);

          const configTarget = yield* fileSystem.readLink(path.join(shadowHome, "config.toml"));
          const logLinkResult = yield* fileSystem
            .readLink(path.join(shadowHome, "log"))
            .pipe(Effect.result);
          const memoriesLinkResult = yield* fileSystem
            .readLink(path.join(shadowHome, "memories"))
            .pipe(Effect.result);
          const tmpLinkResult = yield* fileSystem
            .readLink(path.join(shadowHome, "tmp"))
            .pipe(Effect.result);

          expect(configTarget).toBe(path.join(sharedHome, "config.toml"));
          expect(logLinkResult._tag).toBe("Failure");
          expect(memoriesLinkResult._tag).toBe("Failure");
          expect(tmpLinkResult._tag).toBe("Failure");
        }),
    );

    it.effect("rejects shadow homes that point at the shared home", () =>
      Effect.gen(function* () {
        const sharedHome = yield* makeTempDir("tempo-codex-shared-");
        const layout = yield* resolveCodexHomeLayout(
          decodeCodexSettings({
            homePath: sharedHome,
            shadowHomePath: sharedHome,
          }),
        );

        const error = yield* materializeCodexShadowHome(layout).pipe(Effect.flip);

        expect(error).toBeInstanceOf(CodexShadowHomePathConflictError);
        expect(error).toMatchObject({
          sharedHomePath: sharedHome,
          effectiveHomePath: sharedHome,
        });
        expect(error.message).toBe(
          `Codex shadow home path '${sharedHome}' must be different from the shared home path '${sharedHome}'.`,
        );
      }),
    );

    it.effect.skipIf(!symlinksSupported)(
      "moves shadow copies of shared entries aside and links the shared ones",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const sharedHome = yield* makeTempDir("tempo-codex-shared-");
          const shadowHome = yield* makeTempDir("tempo-codex-shadow-");
          yield* writeTextFile(path.join(sharedHome, "config.toml"), 'model = "shared"\n');
          yield* writeTextFile(path.join(shadowHome, "config.toml"), 'model = "local"\n');
          yield* writeTextFile(path.join(sharedHome, "db-backups", "shared.bak"), "shared");
          yield* writeTextFile(path.join(shadowHome, "db-backups", "local.bak"), "local");
          const layout = yield* resolveCodexHomeLayout(
            decodeCodexSettings({ homePath: sharedHome, shadowHomePath: shadowHome }),
          );

          yield* materializeCodexShadowHome(layout);
          yield* materializeCodexShadowHome(layout);

          expect(yield* fileSystem.readLink(path.join(shadowHome, "config.toml"))).toBe(
            path.join(sharedHome, "config.toml"),
          );
          expect(yield* fileSystem.readLink(path.join(shadowHome, "db-backups"))).toBe(
            path.join(sharedHome, "db-backups"),
          );
          expect(yield* fileSystem.readFileString(path.join(sharedHome, "config.toml"))).toBe(
            'model = "shared"\n',
          );
          expect(yield* fileSystem.readDirectory(path.join(sharedHome, "db-backups"))).toEqual([
            "shared.bak",
          ]);
          const conflictsPath = path.join(shadowHome, ".tempo-shadow-conflicts");
          const backups = yield* fileSystem.readDirectory(conflictsPath);
          expect(backups).toHaveLength(1);
          const backupPath = path.join(conflictsPath, backups[0]!);
          expect(yield* fileSystem.readFileString(path.join(backupPath, "config.toml"))).toBe(
            'model = "local"\n',
          );
          expect(
            yield* fileSystem.readFileString(path.join(backupPath, "db-backups", "local.bak")),
          ).toBe("local");

          // Codex rewriting the same local copy, or a copy equal to the shared one, adds no backup.
          const shadowConfig = path.join(shadowHome, "config.toml");
          for (const contents of ['model = "local"\n', 'model = "shared"\n']) {
            yield* fileSystem.remove(shadowConfig);
            yield* writeTextFile(shadowConfig, contents);
            yield* materializeCodexShadowHome(layout);
            expect(yield* fileSystem.readLink(shadowConfig)).toBe(
              path.join(sharedHome, "config.toml"),
            );
          }
          expect(yield* fileSystem.readDirectory(conflictsPath)).toEqual(backups);
        }),
    );

    it.effect.skipIf(!symlinksSupported)(
      "puts a shadow copy back, with its file mode, when the shared link cannot be made",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const sharedHome = yield* makeTempDir("tempo-codex-shared-");
          const shadowHome = yield* makeTempDir("tempo-codex-shadow-");
          const shadowConfig = path.join(shadowHome, "config.toml");
          yield* writeTextFile(path.join(sharedHome, "config.toml"), 'model = "shared"\n');
          const layout = yield* resolveCodexHomeLayout(
            decodeCodexSettings({ homePath: sharedHome, shadowHomePath: shadowHome }),
          );
          const failingLinks = FileSystem.FileSystem.of({
            ...fileSystem,
            symlink: (target, link) =>
              link === shadowConfig
                ? Effect.fail(
                    PlatformError.systemError({
                      _tag: "PermissionDenied",
                      module: "FileSystem",
                      method: "symlink",
                      pathOrDescriptor: link,
                    }),
                  )
                : fileSystem.symlink(target, link),
          });

          // An identical copy is replaced without a backup; a differing one is backed up.
          for (const contents of ['model = "shared"\n', 'model = "local"\n']) {
            yield* writeTextFile(shadowConfig, contents);
            yield* fileSystem.chmod(shadowConfig, 0o600);

            yield* materializeCodexShadowHome(layout).pipe(
              Effect.provideService(FileSystem.FileSystem, failingLinks),
            );

            expect(yield* fileSystem.readFileString(shadowConfig)).toBe(contents);
            expect((yield* fileSystem.stat(shadowConfig)).mode & 0o777).toBe(0o600);
            const shadowEntries = yield* fileSystem.readDirectory(shadowHome);
            expect(shadowEntries.filter((name) => name.includes("tempo-relink"))).toEqual([]);
          }
        }),
    );

    it.effect.skipIf(!symlinksSupported)(
      "keeps each home's installation id and cloud config cache private",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const sharedHome = yield* makeTempDir("tempo-codex-shared-");
          const shadowHome = yield* makeTempDir("tempo-codex-shadow-");
          const accountFiles = ["installation_id", "cloud-config-bundle-cache.json"];
          for (const name of accountFiles) {
            yield* writeTextFile(path.join(sharedHome, name), "account A");
          }
          yield* writeTextFile(path.join(shadowHome, "installation_id"), "account B");
          yield* fileSystem.symlink(
            path.join(sharedHome, "cloud-config-bundle-cache.json"),
            path.join(shadowHome, "cloud-config-bundle-cache.json"),
          );
          const layout = yield* resolveCodexHomeLayout(
            decodeCodexSettings({ homePath: sharedHome, shadowHomePath: shadowHome }),
          );

          yield* materializeCodexShadowHome(layout);

          expect(yield* fileSystem.readFileString(path.join(shadowHome, "installation_id"))).toBe(
            "account B",
          );
          expect(
            yield* fileSystem.exists(path.join(shadowHome, "cloud-config-bundle-cache.json")),
          ).toBe(false);
          expect(yield* fileSystem.exists(path.join(shadowHome, ".tempo-shadow-conflicts"))).toBe(
            false,
          );
          for (const name of accountFiles) {
            expect(yield* fileSystem.readFileString(path.join(sharedHome, name))).toBe("account A");
          }
        }),
    );

    it.effect("links shared directories as junctions when Windows refuses symlinks", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const sharedHome = yield* makeTempDir("tempo-codex-shared-");
        const shadowRoot = yield* makeTempDir("tempo-codex-shadow-root-");
        const shadowHome = path.join(shadowRoot, "shadow");
        yield* fileSystem.makeDirectory(path.join(sharedHome, "sessions"));

        const layout = yield* resolveCodexHomeLayout(
          decodeCodexSettings({
            homePath: sharedHome,
            shadowHomePath: shadowHome,
          }),
        );

        yield* onWindowsWithoutSymlinks(materializeCodexShadowHome(layout));
        // A second pass finds the junctions already in place.
        yield* onWindowsWithoutSymlinks(materializeCodexShadowHome(layout));
        yield* writeTextFile(path.join(shadowHome, "sessions", "rollout.jsonl"), "{}\n");

        expect(yield* fileSystem.readLink(path.join(shadowHome, "sessions"))).toBe(
          path.join(sharedHome, "sessions"),
        );
        expect(yield* fileSystem.exists(path.join(sharedHome, "sessions", "rollout.jsonl"))).toBe(
          true,
        );
      }),
    );

    it.effect("keeps shared files local when Windows refuses symlinks", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const sharedHome = yield* makeTempDir("tempo-codex-shared-");
        const shadowRoot = yield* makeTempDir("tempo-codex-shadow-root-");
        const shadowHome = path.join(shadowRoot, "shadow");
        yield* writeTextFile(path.join(sharedHome, "config.toml"), 'model = "gpt-5-codex"\n');
        yield* writeTextFile(path.join(sharedHome, "installation_id"), "shared\n");
        // Codex created its own copy after an earlier pass could not link the shared one.
        yield* writeTextFile(path.join(shadowHome, "installation_id"), "shadow\n");

        const layout = yield* resolveCodexHomeLayout(
          decodeCodexSettings({
            homePath: sharedHome,
            shadowHomePath: shadowHome,
          }),
        );

        yield* onWindowsWithoutSymlinks(materializeCodexShadowHome(layout));

        expect(yield* fileSystem.exists(path.join(shadowHome, "config.toml"))).toBe(false);
        expect(yield* fileSystem.readFileString(path.join(shadowHome, "installation_id"))).toBe(
          "shadow\n",
        );
      }),
    );
  });
});
