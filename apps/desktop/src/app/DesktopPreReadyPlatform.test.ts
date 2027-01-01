import { assert, describe, it } from "@effect/vitest";
import * as HostProcess from "@drgloo/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { beforeEach, vi } from "vite-plus/test";

const {
  appendSwitchMock,
  getSwitchValueMock,
  hasSwitchMock,
  registerSchemesMock,
  setDesktopNameMock,
  mkdirSyncMock,
  writeFileSyncMock,
  renameSyncMock,
  copyFileSyncMock,
  execFileSyncMock,
  readFileSyncMock,
  symlinkSyncMock,
  readlinkSyncMock,
} = vi.hoisted(() => ({
  appendSwitchMock: vi.fn(),
  getSwitchValueMock: vi.fn(),
  hasSwitchMock: vi.fn(),
  registerSchemesMock: vi.fn(),
  setDesktopNameMock: vi.fn(),
  mkdirSyncMock: vi.fn(),
  writeFileSyncMock: vi.fn(),
  renameSyncMock: vi.fn(),
  copyFileSyncMock: vi.fn(),
  execFileSyncMock: vi.fn(),
  readFileSyncMock: vi.fn(),
  symlinkSyncMock: vi.fn(),
  readlinkSyncMock: vi.fn(),
}));

vi.mock("electron", () => ({
  app: {
    on: vi.fn(),
    once: vi.fn(),
    setDesktopName: setDesktopNameMock,
    getVersion: () => "0.0.37",
    isPackaged: true,
    getAppPath: () => "/tmp/.mount_Tempo/resources/app.asar",
    commandLine: {
      appendSwitch: appendSwitchMock,
      getSwitchValue: getSwitchValueMock,
      hasSwitch: hasSwitchMock,
    },
  },
  protocol: {
    registerSchemesAsPrivileged: registerSchemesMock,
  },
}));

vi.mock("node:fs", () => ({
  readFileSync: readFileSyncMock,
  existsSync: () => false,
  mkdirSync: mkdirSyncMock,
  writeFileSync: writeFileSyncMock,
  renameSync: renameSyncMock,
  copyFileSync: copyFileSyncMock,
  symlinkSync: symlinkSyncMock,
  readlinkSync: readlinkSyncMock,
}));

vi.mock("node:child_process", () => ({
  execFileSync: execFileSyncMock,
}));

import * as DesktopConfig from "./DesktopConfig.ts";
import * as DesktopPreReadyPlatform from "./DesktopPreReadyPlatform.ts";

const layerPrimaryLinuxStartup = (config: Record<string, string>) =>
  Layer.effectDiscard(DesktopPreReadyPlatform.configureAfterSingleInstanceLock()).pipe(
    Layer.provideMerge(DesktopPreReadyPlatform.layer),
    Layer.provide(Layer.succeed(HostProcess.Platform, "linux")),
    Layer.provide(Layer.succeed(HostProcess.HomeDirectory, "/home/alice")),
    Layer.provide(DesktopConfig.layerTest(config)),
  );

describe("DesktopPreReadyPlatform", () => {
  beforeEach(() => {
    appendSwitchMock.mockReset();
    getSwitchValueMock.mockReset();
    hasSwitchMock.mockReset();
    registerSchemesMock.mockReset();
    setDesktopNameMock.mockReset();
    mkdirSyncMock.mockReset();
    writeFileSyncMock.mockReset();
    renameSyncMock.mockReset();
    copyFileSyncMock.mockReset();
    execFileSyncMock.mockReset();
    readFileSyncMock.mockReset().mockReturnValue("{}");
    symlinkSyncMock.mockReset();
    readlinkSyncMock.mockReset();
  });

  it.effect("persists Linux scaling synchronously across relaunches and settings rewrites", () => {
    vi.stubEnv("VITE_DEV_SERVER_URL", "");
    const scalePath = "/isolated/userdata/linux-device-scale-factor";
    const settingsPath = "/isolated/userdata/desktop-settings.json";
    const files = new Map([[settingsPath, "{}"]]);
    const commandLine = new Map<string, string>();
    readFileSyncMock.mockImplementation((path: string) => {
      const contents = files.get(path);
      if (contents === undefined) throw new Error("ENOENT");
      return contents;
    });
    writeFileSyncMock.mockImplementation((path: string, contents: string) => {
      files.set(path, contents);
    });
    hasSwitchMock.mockImplementation((name: string) => commandLine.has(name));
    getSwitchValueMock.mockImplementation((name: string) => commandLine.get(name) ?? "");
    appendSwitchMock.mockImplementation((name: string, value: string) => {
      commandLine.set(name, value);
    });
    const launch = Effect.scoped(
      Effect.gen(function* () {
        vi.stubEnv("TEMPO_HOME", "/isolated");
        const startup = Promise.resolve().then(() => commandLine.get("force-device-scale-factor"));
        yield* Layer.build(layerPrimaryLinuxStartup({ TEMPO_HOME: "/isolated" }));
        return yield* Effect.promise(() => startup);
      }),
    );

    return Effect.gen(function* () {
      for (const explicitScale of ["1.75", "1"]) {
        commandLine.clear();
        commandLine.set("force-device-scale-factor", explicitScale);
        appendSwitchMock.mockClear();
        assert.equal(yield* launch, explicitScale);
        assert.isFalse(
          appendSwitchMock.mock.calls.some(([name]) => name === "force-device-scale-factor"),
        );
        assert.equal(files.get(scalePath), explicitScale);

        // The settings service discards fields it does not own when rewriting its document.
        files.set(settingsPath, JSON.stringify({ linuxPasswordStore: "basic" }));
        commandLine.clear();
        assert.equal(yield* launch, explicitScale);
      }
    }).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())));
  });

  it.effect(
    "does not write the Linux desktop entry, icon, URL handler, or scale factor before acquiring the single-instance lock",
    () => {
      vi.stubEnv("VITE_DEV_SERVER_URL", "");
      vi.stubEnv("TEMPO_HOME", "/home/alice/.tempo-desktop");
      hasSwitchMock.mockImplementation((name: string) => name === "force-device-scale-factor");
      getSwitchValueMock.mockImplementation((name: string) =>
        name === "force-device-scale-factor" ? "2.5" : "",
      );

      return Effect.scoped(
        Effect.gen(function* () {
          yield* Layer.build(
            DesktopPreReadyPlatform.layer.pipe(
              Layer.provide(Layer.succeed(HostProcess.Platform, "linux")),
              Layer.provide(Layer.succeed(HostProcess.HomeDirectory, "/home/alice")),
              Layer.provide(
                DesktopConfig.layerTest({
                  XDG_DATA_HOME: "/xdg",
                  APPIMAGE: "/Applications/Tempo-Nightly.AppImage",
                  APPIMAGE_SILENT_INSTALL: "true",
                  TEMPO_HOME: "/home/alice/.tempo-desktop",
                }),
              ),
            ),
          );
          assert.equal(mkdirSyncMock.mock.calls.length, 0);
          assert.equal(writeFileSyncMock.mock.calls.length, 0);
        }),
      ).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())));
    },
  );
  it.effect.each([
    { previousEntry: undefined, label: "missing" },
    { previousEntry: 'Exec="/Applications/deleted-previous.AppImage" %U', label: "stale" },
  ])("prepares a $label Linux desktop entry before startup yields", ({ previousEntry }) => {
    vi.stubEnv("VITE_DEV_SERVER_URL", "");
    getSwitchValueMock.mockReturnValue("");
    let desktopName = "tempo.desktop";
    let desktopEntry = previousEntry;
    let stagedEntry: string | undefined;
    let iconInstalled = false;
    let handler: string | undefined;
    const iconSource = "/tmp/.mount_Tempo/resources/app.asar/apps/desktop/prod-resources/icon.png";
    const iconPath = "/xdg/icons/com.drgloo.Tempo.desktop.png";
    const iconBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    readFileSyncMock.mockImplementation((path: string) => {
      if (path === iconSource) return iconBytes;
      return "{}";
    });
    setDesktopNameMock.mockImplementation((name: string) => {
      desktopName = name;
    });
    writeFileSyncMock.mockImplementation((path: string, contents: string | Buffer) => {
      if (path.endsWith(".tmp")) stagedEntry = String(contents);
      if (path === "/xdg/com.drgloo.Tempo/open-url") handler = String(contents);
      if (path === iconPath) iconInstalled = Buffer.compare(Buffer.from(contents), iconBytes) === 0;
    });
    renameSyncMock.mockImplementation((_from: string, to: string) => {
      if (to === "/xdg/applications/com.drgloo.Tempo.desktop") desktopEntry = stagedEntry;
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const portalIdentity = Promise.resolve().then(() => ({
          desktopName,
          desktopEntry,
          iconInstalled,
          handler,
        }));
        yield* Layer.build(
          layerPrimaryLinuxStartup({
            XDG_DATA_HOME: "/xdg",
            APPIMAGE: "/Applications/current.AppImage",
            TEMPO_HOME: " ~/.tempo-desktop ",
          }),
        );
        const identity = yield* Effect.promise(() => portalIdentity);
        assert.equal(identity.desktopName, "com.drgloo.Tempo.desktop");
        assert.include(identity.desktopEntry ?? "", "Exec=/xdg/com.drgloo.Tempo/open-url %U");
        assert.include(identity.handler ?? "", "app='/Applications/current.AppImage'");
        assert.include(identity.handler ?? "", "TEMPO_HOME='/home/alice/.tempo-desktop'");
        assert.include(identity.desktopEntry ?? "", "Name=Tempo (Beta)");
        assert.include(identity.desktopEntry ?? "", "StartupNotify=true");
        assert.include(identity.desktopEntry ?? "", "MimeType=x-scheme-handler/tempo;");
        assert.include(identity.desktopEntry ?? "", "Icon=/xdg/icons/com.drgloo.Tempo.desktop.png");
        assert.equal(
          copyFileSyncMock.mock.calls.length,
          0,
          "icon must not be copied out of the app bundle",
        );
        assert.isTrue(identity.iconInstalled, "icon must be written from the bundled bytes");
      }),
    ).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())));
  });

  it.effect.each([{ relaunchedByUpdater: "true", restored: true }])(
    "restores the versioned AppImage path an update removed (updater relaunch: $relaunchedByUpdater)",
    ({ relaunchedByUpdater, restored }) => {
      vi.stubEnv("VITE_DEV_SERVER_URL", "");
      getSwitchValueMock.mockReturnValue("");
      const entryPath = "/xdg/applications/com.drgloo.Tempo.desktop";
      const files = new Map([[entryPath, "Exec=/Applications/Tempo-0.1.8-x86_64.AppImage %U\n"]]);
      readFileSyncMock.mockImplementation((path: string) => files.get(path) ?? "{}");
      writeFileSyncMock.mockImplementation((path: string, contents: string | Buffer) => {
        files.set(path, String(contents));
      });

      return Effect.scoped(
        Effect.gen(function* () {
          yield* Layer.build(
            layerPrimaryLinuxStartup({
              XDG_DATA_HOME: "/xdg",
              APPIMAGE: "/Applications/Tempo-x86_64.AppImage",
              APPIMAGE_SILENT_INSTALL: relaunchedByUpdater,
            }),
          );
          assert.deepEqual(
            symlinkSyncMock.mock.calls,
            restored
              ? [["Tempo-x86_64.AppImage", "/Applications/Tempo-0.1.8-x86_64.AppImage"]]
              : [],
          );
          assert.include(
            files.get("/xdg/com.drgloo.Tempo/open-url"),
            "app='/Applications/Tempo-x86_64.AppImage'",
          );
        }),
      ).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())));
    },
  );

  it.effect.each([
    { appImage: "", userEntry: undefined, packagedHandler: true },
    { appImage: "/portable/Tempo.AppImage", userEntry: undefined, packagedHandler: false },
    { appImage: "", userEntry: "[Desktop Entry]\nHidden=true", packagedHandler: false },
  ])("resolves the effective packaged URL handler with $appImage and $userEntry", (testCase) => {
    vi.stubEnv("VITE_DEV_SERVER_URL", "");
    const systemEntry = [
      "[Desktop Entry]",
      `Exec="${process.execPath}" %U`,
      "Type=Application",
      "MimeType=x-scheme-handler/tempo;x-scheme-handler/tempo-dev;",
    ].join("\n");
    readFileSyncMock.mockImplementation((path: string) => {
      if (path === "/system/applications/tempo.desktop") return systemEntry;
      if (path === "/xdg/applications/tempo.desktop" && testCase.userEntry !== undefined) {
        return testCase.userEntry;
      }
      throw Object.assign(new Error("Missing fixture"), { code: "ENOENT" });
    });
    return Effect.scoped(
      Effect.gen(function* () {
        const context = yield* Layer.build(
          layerPrimaryLinuxStartup({
            XDG_DATA_HOME: "/xdg",
            XDG_DATA_DIRS: "/system",
            ...(testCase.appImage === undefined ? {} : { APPIMAGE: testCase.appImage }),
          }),
        );
        const options = Context.get(
          context,
          DesktopPreReadyPlatform.DesktopPreReadyElectronOptions,
        );
        assert.equal(
          options.installedUrlHandler,
          testCase.packagedHandler ? "tempo.desktop" : null,
        );
        const identity = writeFileSyncMock.mock.calls.find(([path]) => path.endsWith(".tmp"))?.[1];
        assert.isString(identity);
        assert.equal(identity.includes("MimeType="), !testCase.packagedHandler);
      }),
    ).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())));
  });

  it.effect("keeps the .deb entry on the link a running instance registered", () => {
    vi.stubEnv("VITE_DEV_SERVER_URL", "");
    getSwitchValueMock.mockReturnValue("");
    const execPath = process.execPath;
    process.execPath = "/opt/Tempo (Beta)/tempo";
    readlinkSyncMock.mockReturnValue(process.execPath);

    return Effect.scoped(
      Effect.gen(function* () {
        yield* Layer.build(layerPrimaryLinuxStartup({ XDG_DATA_HOME: "/xdg" }));
        const entry = writeFileSyncMock.mock.calls.find(([path]) => path.endsWith(".tmp"))?.[1];
        assert.include(String(entry), "Exec=/xdg/com.drgloo.Tempo/tempo %U");
      }),
    ).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          process.execPath = execPath;
          vi.unstubAllEnvs();
        }),
      ),
    );
  });

  it.effect("points the early portal entry at a configured distribution launcher", () => {
    vi.stubEnv("VITE_DEV_SERVER_URL", "");
    getSwitchValueMock.mockReturnValue("");
    let stagedEntry: string | undefined;
    let entry: string | undefined;
    writeFileSyncMock.mockImplementation((path: string, contents: string | Buffer) => {
      if (path.endsWith(".tmp")) stagedEntry = String(contents);
    });
    renameSyncMock.mockImplementation((_from: string, to: string) => {
      if (to === "/xdg/applications/com.drgloo.Tempo.desktop") entry = stagedEntry;
    });

    return Effect.scoped(
      Effect.gen(function* () {
        yield* Layer.build(
          layerPrimaryLinuxStartup({
            XDG_DATA_HOME: "/xdg",
            APPIMAGE: "/Applications/current.AppImage",
            TEMPO_DESKTOP_LAUNCHER_PATH: " /opt/Tempo/tempo ",
          }),
        );
        assert.include(entry ?? "", "Exec=/opt/Tempo/tempo %U");
      }),
    ).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())));
  });

  it.effect("acquires a synchronous pre-ready layer before an asynchronous startup layer", () =>
    Effect.gen(function* () {
      class AsyncStartup extends Context.Service<AsyncStartup, { readonly ready: true }>()(
        "@drgloo/desktop/app/DesktopPreReadyPlatform.test/AsyncStartup",
      ) {}

      const events: Array<string> = [];
      registerSchemesMock.mockImplementation(() => {
        events.push("pre-ready");
      });

      const layerPreReady = DesktopPreReadyPlatform.layer.pipe(
        Layer.provide(Layer.succeed(HostProcess.Platform, "darwin")),
      );

      const layerAsyncStartup = Layer.effect(
        AsyncStartup,
        Effect.promise(() => Promise.resolve()).pipe(
          Effect.map(() => {
            events.push("async-startup");
            return { ready: true as const };
          }),
        ),
      );

      const layerRuntime = layerAsyncStartup.pipe(
        Layer.flatMap((startupContext) => Layer.succeedContext(startupContext)),
        Layer.provideMerge(layerPreReady),
      );

      const result = yield* Effect.all({
        asyncStartup: AsyncStartup,
        preReady: DesktopPreReadyPlatform.DesktopPreReadyElectronOptions,
      }).pipe(Effect.provide(layerRuntime));

      assert.deepEqual(result, {
        asyncStartup: { ready: true },
        preReady: {
          linux: null,
          installedUrlHandler: null,
          linuxPasswordStoreCommandLine: null,
          completeForwardedLaunch: Effect.void,
        },
      });
      assert.deepEqual(events, ["pre-ready", "async-startup"]);
      assert.equal(registerSchemesMock.mock.calls.length, 1);
      assert.deepEqual(
        appendSwitchMock.mock.calls.map(([name]) => name),
        ["disable-features"],
      );
      assert.equal(setDesktopNameMock.mock.calls.length, 0);
    }),
  );

  it.effect("ignores a relative XDG_DATA_HOME for the Linux desktop entry", () => {
    vi.stubEnv("VITE_DEV_SERVER_URL", "");
    getSwitchValueMock.mockReturnValue("");

    return Effect.scoped(
      Effect.gen(function* () {
        yield* Layer.build(layerPrimaryLinuxStartup({ XDG_DATA_HOME: "data" }));
        assert.equal(
          renameSyncMock.mock.calls[0]?.[1],
          "/home/alice/.local/share/applications/com.drgloo.Tempo.desktop",
        );
      }),
    ).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())));
  });
});
