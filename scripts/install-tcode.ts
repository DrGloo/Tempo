#!/usr/bin/env node
// @effect-diagnostics nodeBuiltinImport:off - resolves home directory and script URL via node:os/node:url.
import * as NodeOS from "node:os";
import * as NodeURL from "node:url";

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@drgloo/shared/HostProcess";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

const MARKER = "# Written by Tempo's `vp run code:install`";

class LauncherExistsError extends Schema.TaggedError<LauncherExistsError>()("LauncherExistsError", {
  path: Schema.String,
}) {
  override get message(): string {
    return `${this.path} already exists and was not written by this installer. Move it away and retry.`;
  }
}

const shellQuote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const repoRoot = path.resolve(path.dirname(NodeURL.fileURLToPath(import.meta.url)), "..");
  const serverEntry = path.join(repoRoot, "apps/server/src/bin.ts");
  const binDirectory = path.join(NodeOS.homedir(), ".local", "bin");
  const launcherPath = path.join(binDirectory, "tcode");

  const launcher = `#!/bin/sh
${MARKER}: runs \`tempo code\` from this checkout.
exec node ${shellQuote(serverEntry)} code "$@"
`;

  yield* fs.makeDirectory(binDirectory, { recursive: true });
  // Writing through a symlink would overwrite whatever it points at.
  const isLink = Option.isSome(yield* fs.readLink(launcherPath).pipe(Effect.option));
  const isForeign =
    !isLink &&
    (yield* fs.exists(launcherPath)) &&
    !(yield* fs.readFileString(launcherPath)).includes(MARKER);
  if (isLink || isForeign) return yield* new LauncherExistsError({ path: launcherPath });
  yield* fs.writeFileString(launcherPath, launcher);
  // A write mode only applies to new files.
  yield* fs.chmod(launcherPath, 0o755);

  const pathEnv = yield* Config.String("PATH").pipe(Config.withDefault(""));
  const platform = yield* HostProcess.Platform;
  const delimiter = platform === "win32" ? ";" : ":";
  const onPath = pathEnv.split(delimiter).includes(binDirectory);
  yield* Console.log(`Installed ${launcherPath} -> ${serverEntry}`);
  if (!onPath) {
    yield* Console.log(`Add ${binDirectory} to your PATH to run \`tcode\`.`);
  }
}).pipe(Effect.provide(NodeServices.layer));

NodeRuntime.runMain(program);
