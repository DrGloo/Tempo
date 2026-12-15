// @effect-diagnostics nodeBuiltinImport:off -- Ed25519 verification uses the Node key API.
import * as NodeCrypto from "node:crypto";

import { releasePublicKey } from "@drgloo/shared/releaseSignature";

export type SignedPlatform = "mac" | "win" | "appimage" | "deb";
export type SignedArch = "arm64" | "x64";

const signatureFields = {
  mac: { arm64: "tempoMacArm64", x64: "tempoMacX64" },
  win: { arm64: "tempoWinArm64", x64: "tempoWinX64" },
  appimage: { arm64: "tempoAppImageArm64", x64: "tempoAppImageX64" },
  deb: { arm64: "tempoDebArm64", x64: "tempoDebX64" },
} as const;

export function signatureField(platform: SignedPlatform, arch: SignedArch) {
  return signatureFields[platform][arch];
}

export function updateFileName(platform: SignedPlatform, version: string, arch: SignedArch) {
  if (platform === "appimage") {
    const prefix = version.includes("-nightly.") ? "Tempo-Nightly" : "Tempo";
    return `${prefix}-${arch === "x64" ? "x86_64" : arch}.AppImage`;
  }
  if (platform === "deb") return `Tempo-${version}-${arch === "x64" ? "amd64" : arch}.deb`;
  return `Tempo-${version}-${arch}.${platform === "mac" ? "zip" : "exe"}`;
}

export function desktopUpdatePayload(
  platform: SignedPlatform,
  version: string,
  arch: SignedArch,
  sha512: string,
) {
  const domain = {
    mac: "com.drgloo.tempo/mac-zip/v1",
    win: "com.drgloo.tempo/windows-nsis/v1",
    appimage: "com.drgloo.tempo/linux-appimage/v1",
    deb: "com.drgloo.tempo/linux-deb/v1",
  }[platform];
  return Buffer.from(JSON.stringify([domain, version, arch, sha512]));
}

export function verifyDesktopUpdate(
  platform: SignedPlatform,
  version: string,
  arch: SignedArch,
  sha512: string,
  signature: unknown,
  publicKey = releasePublicKey,
) {
  if (
    typeof signature !== "string" ||
    !/^[A-Za-z0-9+/]{86}==$/u.test(signature) ||
    !NodeCrypto.verify(
      null,
      desktopUpdatePayload(platform, version, arch, sha512),
      publicKey,
      Buffer.from(signature, "base64"),
    )
  ) {
    throw new Error("Invalid or missing Tempo desktop update signature.");
  }
}
