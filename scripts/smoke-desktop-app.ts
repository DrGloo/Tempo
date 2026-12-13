// @effect-diagnostics nodeBuiltinImport:off globalConsole:off globalDate:off globalFetch:off
// Launches a packaged desktop app against a seeded Tempo home, opens a thread, and checks its
// messages render. Release jobs run it so a build whose backend or bundle cannot start fails
// before it is published.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeUtil from "node:util";
import { _electron, type ElectronApplication } from "playwright-core";

// A snapshot from an older build on purpose: the packaged server must migrate it forward, as it
// does for every upgrading user. It holds one project and two threads, nothing else.
const FIXTURE_DB = NodePath.join(import.meta.dirname, "fixtures/desktop-launch/statev2.sqlite");
const THREAD_TITLE = "Release launch check";
const THREAD_MESSAGE = "The release opens and shows this thread.";
const STEP_TIMEOUT_MS = 60_000;

const { values } = NodeUtil.parseArgs({
  options: {
    executable: { type: "string" },
    // An unpackaged app directory for a plain Electron executable, as PR CI runs it.
    app: { type: "string" },
    "artifacts-dir": { type: "string" },
  },
});
const executable = values.executable;
if (!executable)
  throw new Error(
    "Usage: smoke-desktop-app.ts --executable <app> [--app <dir>] [--artifacts-dir <dir>]",
  );
const artifactsDir = NodePath.resolve(values["artifacts-dir"] ?? "desktop-launch-check");

const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tempo-desktop-launch-"));
const tempoHome = NodePath.join(home, "tempo");
NodeFS.mkdirSync(NodePath.join(tempoHome, "userdata"), { recursive: true });
NodeFS.copyFileSync(FIXTURE_DB, NodePath.join(tempoHome, "userdata/statev2.sqlite"));

async function reserveLocalPort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = NodeNet.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Could not reserve a local port.")));
        return;
      }
      const { port } = address;
      server.close((closeError) => (closeError ? reject(closeError) : resolve(port)));
    });
  });
}

let step = "launching the app";
let app: ElectronApplication | undefined;
let packagedChild: NodeChildProcess.ChildProcess | undefined;
try {
  // Packaged builds flip Electron's enableNodeCliInspectArguments fuse off, which blocks
  // Playwright's --inspect=0 handshake. Launch packaged binaries directly and probe the bundled
  // server + UI; keep full Playwright window checks for unpackaged (--app) builds.
  if (!values.app) {
    const port = await reserveLocalPort();
    const baseUrl = `http://127.0.0.1:${port}`;
    let exitedMessage: string | undefined;
    packagedChild = NodeChildProcess.spawn(executable, ["--no-sandbox"], {
      env: {
        ...process.env,
        XDG_CONFIG_HOME: NodePath.join(home, ".config"),
        XDG_DATA_HOME: NodePath.join(home, ".local/share"),
        TEMPO_HOME: tempoHome,
        TEMPO_PORT: String(port),
        TEMPO_DISABLE_AUTO_UPDATE: "true",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    packagedChild.once("exit", (code, signal) => {
      exitedMessage = `Packaged app exited early (code=${String(code)}, signal=${String(signal)}).`;
    });

    step = `waiting for bundled backend at ${baseUrl}`;
    const deadline = Date.now() + STEP_TIMEOUT_MS;
    let ready = false;
    while (Date.now() < deadline) {
      if (exitedMessage) throw new Error(exitedMessage);
      try {
        const [envRes, uiRes] = await Promise.all([
          fetch(`${baseUrl}/.well-known/tempo/environment`, { signal: AbortSignal.timeout(2_000) }),
          fetch(`${baseUrl}/`, { signal: AbortSignal.timeout(2_000) }),
        ]);
        if (envRes.ok && uiRes.ok) {
          const envJson = (await envRes.json()) as { environmentId?: unknown };
          const html = await uiRes.text();
          if (typeof envJson.environmentId === "string" && html.includes("<html")) {
            ready = true;
            break;
          }
        }
      } catch {
        // Server is still booting.
      }
      await NodeTimersPromises.setTimeout(250);
    }
    if (!ready) {
      throw new Error(`Timed out after ${STEP_TIMEOUT_MS}ms waiting for ${baseUrl} to respond.`);
    }
    console.log(
      "Desktop launch check passed: packaged app booted and served the migrated backend and UI.",
    );
  } else {
    app = await _electron.launch({
      executablePath: executable,
      // Linux CI runners do not allow the Chromium sandbox's user namespaces.
      args: [NodePath.resolve(values.app), "--no-sandbox"],
      // HOME stays real: on macOS a fake HOME has no login keychain, and safeStorage blocks the
      // main process on a keychain dialog. macOS keeps its Electron profile in the runner's HOME.
      env: {
        ...process.env,
        XDG_CONFIG_HOME: NodePath.join(home, ".config"),
        XDG_DATA_HOME: NodePath.join(home, ".local/share"),
        TEMPO_HOME: tempoHome,
        TEMPO_DISABLE_AUTO_UPDATE: "true",
      },
      timeout: STEP_TIMEOUT_MS,
    });
    // A backend that never starts leaves no window, or only the "could not start" window, so the
    // thread wait below fails either way and its screenshot shows the startup error.
    step = "waiting for the first window";
    const page = await app.firstWindow({ timeout: STEP_TIMEOUT_MS });
    try {
      step = `finding "${THREAD_TITLE}" in the sidebar`;
      const thread = page.locator("li[data-thread-item]", { hasText: THREAD_TITLE });
      await thread.waitFor({ timeout: STEP_TIMEOUT_MS });
      step = "opening the thread";
      await thread.click();
      await page.getByText(THREAD_MESSAGE).waitFor({ timeout: STEP_TIMEOUT_MS });
    } catch (error) {
      try {
        NodeFS.mkdirSync(artifactsDir, { recursive: true });
        await page.screenshot({ path: NodePath.join(artifactsDir, "window.png"), timeout: 10_000 });
      } catch (artifactError) {
        console.error("Could not save the smoke check screenshot.", artifactError);
      }
      throw error;
    }
    console.log("Desktop launch check passed: the app opened and showed the seeded thread.");
  }
} catch (error) {
  console.error(`Desktop launch check failed while ${step}.`);
  console.error(error instanceof Error ? error.message : error);
  try {
    NodeFS.mkdirSync(artifactsDir, { recursive: true });
    const logs = NodePath.join(tempoHome, "userdata/logs");
    if (NodeFS.existsSync(logs)) {
      NodeFS.cpSync(logs, NodePath.join(artifactsDir, "logs"), { recursive: true });
      const serverLog = NodePath.join(logs, "server-child.log");
      if (NodeFS.existsSync(serverLog)) {
        console.error("\nLast backend output (server-child.log):");
        console.error(NodeFS.readFileSync(serverLog, "utf8").split("\n").slice(-20).join("\n"));
      }
    }
  } catch (artifactError) {
    console.error("Could not save smoke check artifacts.", artifactError);
  }
  process.exitCode = 1;
} finally {
  if (packagedChild && packagedChild.exitCode === null && packagedChild.signalCode === null) {
    const exited = new Promise<void>((resolve) => {
      packagedChild!.once("exit", () => resolve());
    });
    packagedChild.kill("SIGTERM");
    await Promise.race([exited, NodeTimersPromises.setTimeout(5_000, undefined, { ref: false })]);
    if (packagedChild.exitCode === null && packagedChild.signalCode === null) {
      packagedChild.kill("SIGKILL");
    }
  }
  if (app) {
    // A hung app never finishes closing; kill it so the job does not wait for its timeout.
    // Playwright drops the process handle once the app closes, so read it first.
    const child = app.process();
    const closed = app.close().catch(() => {});
    await Promise.race([closed, NodeTimersPromises.setTimeout(10_000, undefined, { ref: false })]);
    child.kill("SIGKILL");
  }
  NodeFS.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
