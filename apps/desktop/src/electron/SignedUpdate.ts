// @effect-diagnostics nodeBuiltinImport:off -- Hash the exact installer electron-updater will execute.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { AppImageUpdater, DebUpdater, NsisUpdater, UpdateInfo } from "electron-updater";
import {
  signatureField,
  updateFileName,
  verifyDesktopUpdate,
  type SignedArch,
  type SignedPlatform,
} from "../../../../scripts/lib/desktop-update-signature.ts";

export interface DesktopDownload {
  readonly version: string;
  readonly downloadedFile?: string | undefined;
  readonly tempoMacArm64?: unknown;
  readonly tempoMacX64?: unknown;
  readonly tempoWinArm64?: unknown;
  readonly tempoWinX64?: unknown;
  readonly tempoAppImageArm64?: unknown;
  readonly tempoAppImageX64?: unknown;
  readonly tempoDebArm64?: unknown;
  readonly tempoDebX64?: unknown;
}

export function verifyUpdateOffer(
  platform: SignedPlatform,
  info: UpdateInfo & DesktopDownload,
  arch: SignedArch,
) {
  const name = updateFileName(platform, info.version, arch);
  const artifact = info.files.find((file) => file.url === name);
  if (!artifact) throw new Error(`Missing Tempo update file ${name}.`);
  if (
    platform === "win" &&
    ("packages" in info ||
      info.files.some(
        (file) =>
          file.url !== updateFileName("win", info.version, "arm64") &&
          file.url !== updateFileName("win", info.version, "x64"),
      ))
  ) {
    throw new Error("Expected standalone Tempo Windows installers.");
  }
  if (
    (platform === "appimage" || platform === "deb") &&
    info.files.some(
      (file) =>
        file.url !== updateFileName("appimage", info.version, arch) &&
        file.url !== updateFileName("deb", info.version, arch),
    )
  ) {
    throw new Error("Expected standalone Tempo Linux installers.");
  }
  verifyDesktopUpdate(
    platform,
    info.version,
    arch,
    artifact.sha512,
    info[signatureField(platform, arch)],
  );
}

export async function verifyDownloadedUpdate(
  platform: SignedPlatform,
  download: DesktopDownload,
  arch: SignedArch,
  path: string,
) {
  const hash = NodeCrypto.createHash("sha512");
  for await (const chunk of NodeFS.createReadStream(path)) hash.update(chunk);
  verifyDesktopUpdate(
    platform,
    download.version,
    arch,
    hash.digest("base64"),
    download[signatureField(platform, arch)],
  );
}

export async function verifyCachedInstaller(
  platform: Exclude<SignedPlatform, "mac">,
  updater: NsisUpdater | AppImageUpdater | DebUpdater,
  download: DesktopDownload | undefined,
  arch: SignedArch,
) {
  // electron-updater reads its own cached path at launch, which can differ from the download event.
  const path = updater["downloadedUpdateHelper"]?.file;
  if (
    !download ||
    !path ||
    path !== download.downloadedFile ||
    NodePath.basename(path) !== updateFileName(platform, download.version, arch)
  ) {
    throw new Error("The cached installer does not match the downloaded update.");
  }
  await verifyDownloadedUpdate(platform, download, arch, path);
  if (
    updater["downloadedUpdateHelper"]?.file !== path ||
    updater["downloadedUpdateHelper"]?.packageFile != null
  ) {
    throw new Error("The installer changed during verification.");
  }
}
