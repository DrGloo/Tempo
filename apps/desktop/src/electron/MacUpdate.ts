// @effect-diagnostics nodeBuiltinImport:off -- Electron hands off a verified bundle to a process that outlives its runtime.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { verifyDownloadedUpdate, type DesktopDownload } from "./SignedUpdate.ts";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);

async function startInstaller(helper: string, installed: string, candidate: string) {
  const child = NodeChildProcess.spawn(helper, [installed, candidate], {
    detached: true,
    stdio: ["ignore", "pipe", "ignore"],
    cwd: "/",
  });
  await new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", () => reject(new Error("Mac update helper exited before handoff.")));
    child.stdout.setEncoding("utf8");
    let response = "";
    child.stdout.on("data", (data: string) => {
      response += data;
      if (response === "ready\n") resolve();
    });
  });
  child.unref();
}

export async function installMacUpdate(
  helper: string,
  download: DesktopDownload | undefined,
  arch: "arm64" | "x64",
) {
  if (!download?.downloadedFile) throw new Error("Missing downloaded Mac update.");
  const installed = NodePath.resolve(helper, "../../..");
  if (!installed.endsWith(".app")) throw new Error("Expected a packaged Mac application.");
  const stage = await NodeFSP.mkdtemp(NodePath.join(NodePath.dirname(installed), ".tempo-update-"));
  try {
    // Copy first so cache replacement cannot change the bytes between verification and extraction.
    const archive = NodePath.join(stage, "update.zip");
    await NodeFSP.copyFile(download.downloadedFile, archive, NodeFS.constants.COPYFILE_FICLONE);
    await verifyDownloadedUpdate("mac", download, arch, archive);
    await execFile("/usr/bin/ditto", ["-x", "-k", archive, stage]);
    await NodeFSP.unlink(archive);
    const bundles = (await NodeFSP.readdir(stage, { withFileTypes: true })).filter(
      (entry) => entry.isDirectory() && entry.name.endsWith(".app"),
    );
    if (bundles.length !== 1 || !bundles[0])
      throw new Error("Expected one Tempo app in the Mac update.");
    const candidate = NodePath.join(stage, bundles[0].name);
    const plist = NodePath.join(candidate, "Contents/Info.plist");
    const read = async (key: string) =>
      (await execFile("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", plist])).stdout.trim();
    if (
      (await read("CFBundleIdentifier")) !== "com.drgloo.tempo" ||
      (await read("CFBundleShortVersionString")) !== download.version
    ) {
      throw new Error("Mac update does not match the offered Tempo version.");
    }
    const binary = NodePath.join(candidate, "Contents/MacOS", await read("CFBundleExecutable"));
    await NodeFSP.access(binary, NodeFS.constants.X_OK);
    await startInstaller(helper, installed, candidate);
  } catch (error) {
    await NodeFSP.rm(stage, { force: true, recursive: true });
    throw error;
  }
}
