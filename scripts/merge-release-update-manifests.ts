#!/usr/bin/env node

// @effect-diagnostics nodeBuiltinImport:off -- Ed25519 signing uses the Node key API.
import * as NodeCrypto from "node:crypto";
import { releasePublicKey, signChecksums } from "@drgloo/shared/releaseSignature";
import { CLI_RELEASE_CHECKSUMS_FILE } from "@drgloo/shared/cliRelease";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Argument, Command, Flag } from "effect/cli";

import {
  desktopUpdatePayload,
  type SignedArch,
  type SignedPlatform,
  signatureField,
  updateFileName,
} from "./lib/desktop-update-signature.ts";
import { parseUpdateManifest, serializeUpdateManifest } from "./lib/update-manifest.ts";
import { mergeUpdateManifestFiles, type UpdateManifestPlatform } from "./merge-update-manifests.ts";

interface ReleaseUpdateManifestMerge {
  readonly platform: UpdateManifestPlatform;
  readonly channel: string;
  readonly primary: string;
  readonly secondary: string;
  readonly output: string;
}

function pairArchitectures(
  platformLabel: string,
  arm64: ReadonlyMap<string, string>,
  x64: ReadonlyMap<string, string>,
): ReadonlyArray<{ readonly channel: string; readonly arm64: string; readonly x64: string }> {
  const channels = new Set([...arm64.keys(), ...x64.keys()]);
  if (channels.size === 0) {
    throw new Error(
      `Incomplete ${platformLabel} updater manifests: no architecture manifests found.`,
    );
  }
  return [...channels].toSorted().map((channel) => {
    const arm64Manifest = arm64.get(channel);
    const x64Manifest = x64.get(channel);
    if (arm64Manifest === undefined || x64Manifest === undefined) {
      const missing = arm64Manifest === undefined ? "arm64" : "x64";
      throw new Error(
        `Incomplete ${platformLabel} updater manifests: ${channel} is missing its ${missing} manifest.`,
      );
    }
    return { channel, arm64: arm64Manifest, x64: x64Manifest };
  });
}

function planReleaseUpdateManifestMerges(
  fileNames: ReadonlyArray<string>,
): ReadonlyArray<ReleaseUpdateManifestMerge> {
  const macArm64 = new Map<string, string>();
  const macX64 = new Map<string, string>();
  const winArm64 = new Map<string, string>();
  const winX64 = new Map<string, string>();

  for (const fileName of fileNames) {
    if (fileName.startsWith("builder-debug")) continue;

    const macArm64Match = /^(.+)-mac\.yml$/u.exec(fileName);
    if (macArm64Match?.[1] !== undefined) {
      macArm64.set(macArm64Match[1], fileName);
      continue;
    }
    const macX64Match = /^(.+)-mac-x64\.yml$/u.exec(fileName);
    if (macX64Match?.[1] !== undefined) {
      macX64.set(macX64Match[1], fileName);
      continue;
    }
    const winMatch = /^(.+)-win-(arm64|x64)\.yml$/u.exec(fileName);
    if (winMatch?.[1] !== undefined) {
      (winMatch[2] === "arm64" ? winArm64 : winX64).set(winMatch[1], fileName);
    }
  }

  // electron-builder names the macOS arm64 manifest without an arch suffix,
  // so the merged macOS feed keeps that name; Windows gets `<channel>.yml`.
  return [
    ...pairArchitectures("macOS", macArm64, macX64).map(
      ({ channel, arm64, x64 }): ReleaseUpdateManifestMerge => ({
        channel,
        platform: "mac",
        primary: arm64,
        secondary: x64,
        output: arm64,
      }),
    ),
    ...pairArchitectures("Windows", winArm64, winX64).map(
      ({ channel, arm64, x64 }): ReleaseUpdateManifestMerge => ({
        channel,
        platform: "win",
        primary: x64,
        secondary: arm64,
        output: `${channel}.yml`,
      }),
    ),
  ];
}

class ReleaseSigningError extends Schema.TaggedError<ReleaseSigningError>()("ReleaseSigningError", {
  message: Schema.String,
}) {}

const readSigningKey = Effect.fn("readSigningKey")(function* () {
  const secret = yield* Config.Redacted("TEMPO_DESKTOP_UPDATE_PRIVATE_KEY");
  const key = yield* Effect.try({
    try: () => NodeCrypto.createPrivateKey(Redacted.value(secret)),
    catch: () => new ReleaseSigningError({ message: "Invalid release signing key." }),
  });
  if (!NodeCrypto.createPublicKey(key).equals(NodeCrypto.createPublicKey(releasePublicKey))) {
    return yield* new ReleaseSigningError({
      message: "Release signing key does not match the pinned public key.",
    });
  }
  return key;
});

const signDesktopManifest = Effect.fn("signDesktopManifest")(function* (
  output: string,
  key: NodeCrypto.KeyObject,
  targets: ReadonlyArray<readonly [SignedPlatform, SignedArch]>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platformLabel = path.basename(output);
  const manifest = parseUpdateManifest(yield* fs.readFileString(output), output, platformLabel);
  const extras = { ...manifest.extras };
  for (const [platform, arch] of targets) {
    const name = updateFileName(platform, manifest.version, arch);
    const artifact = manifest.files.find((file) => file.url === name);
    if (!artifact || path.basename(name) !== name) {
      return yield* new ReleaseSigningError({
        message: `Missing ${platformLabel} update for ${arch}.`,
      });
    }
    const hash = NodeCrypto.createHash("sha512");
    yield* fs
      .stream(path.join(path.dirname(output), name))
      .pipe(Stream.runForEach((chunk) => Effect.sync(() => hash.update(chunk))));
    if (hash.digest("base64") !== artifact.sha512) {
      return yield* new ReleaseSigningError({
        message: `${platformLabel} update checksum mismatch for ${arch}.`,
      });
    }
    extras[signatureField(platform, arch)] = NodeCrypto.sign(
      null,
      desktopUpdatePayload(platform, manifest.version, arch, artifact.sha512),
      key,
    ).toString("base64");
  }
  yield* fs.writeFileString(
    output,
    serializeUpdateManifest({ ...manifest, extras }, { platformLabel }),
  );
});

export const mergeReleaseUpdateManifestFiles = Effect.fn("mergeReleaseUpdateManifestFiles")(
  function* (releaseAssetsDirArg: string, signUpdates = false) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const releaseAssetsDir = path.resolve(releaseAssetsDirArg);
    const files = yield* fs.readDirectory(releaseAssetsDir);
    const plans = planReleaseUpdateManifestMerges(files);

    const key = signUpdates ? yield* readSigningKey() : undefined;
    yield* Effect.forEach(
      plans,
      (plan) => {
        const primary = path.join(releaseAssetsDir, plan.primary);
        const secondary = path.join(releaseAssetsDir, plan.secondary);
        const output = path.join(releaseAssetsDir, plan.output);
        return mergeUpdateManifestFiles(plan.platform, primary, secondary, output).pipe(
          Effect.andThen(
            key
              ? signDesktopManifest(output, key, [
                  [plan.platform, "arm64"],
                  [plan.platform, "x64"],
                ])
              : Effect.void,
          ),
          Effect.andThen(
            Effect.forEach(
              [primary, secondary].filter((source) => source !== output),
              (source) => fs.remove(source),
              { discard: true },
            ),
          ),
        );
      },
      { discard: true },
    );
    if (key) {
      const channels = new Set(plans.map((plan) => plan.channel));
      for (const file of files) {
        const channel = /^(.+)-linux(?:-arm64)?\.yml$/u.exec(file)?.[1];
        if (channel) channels.add(channel);
      }
      for (const channel of channels) {
        for (const arch of ["arm64", "x64"] as const) {
          const suffix = arch === "arm64" ? "-arm64" : "";
          yield* signDesktopManifest(
            path.join(releaseAssetsDir, `${channel}-linux${suffix}.yml`),
            key,
            [
              ["appimage", arch],
              ["deb", arch],
            ],
          );
        }
      }
      const checksums = path.join(releaseAssetsDir, CLI_RELEASE_CHECKSUMS_FILE);
      const body = yield* fs.readFileString(checksums);
      yield* fs.writeFileString(checksums, signChecksums(body, key));
    }
  },
);

export const mergeReleaseUpdateManifestsCommand = Command.make(
  "merge-release-update-manifests",
  {
    signUpdates: Flag.Boolean("sign-updates").pipe(Flag.withDefault(false)),
    releaseAssetsDir: Argument.String("release-assets-dir").pipe(
      Argument.withDescription("Directory containing every desktop release artifact."),
    ),
  },
  ({ releaseAssetsDir, signUpdates }) =>
    mergeReleaseUpdateManifestFiles(releaseAssetsDir, signUpdates),
).pipe(
  Command.withDescription(
    "Merge desktop manifests and optionally sign desktop updates and CLI checksums.",
  ),
);

if (import.meta.main) {
  Command.run(mergeReleaseUpdateManifestsCommand, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
