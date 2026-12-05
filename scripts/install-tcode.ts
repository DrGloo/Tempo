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
import * as Path from "effect/Path";

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const repoRoot = path.resolve(path.dirname(NodeURL.fileURLToPath(import.meta.url)), "..");
  const serverEntry = path.join(repoRoot, "apps/server/src/bin.ts");
  const binDirectory = path.join(NodeOS.homedir(), ".local", "bin");
  const launcherPath = path.join(binDirectory, "tcode");

  const launcher = `#!/bin/sh
# Written by Tempo's \`vp run code:install\`: runs \`tempo code\` from this checkout.
exec node '${serverEntry}' code "$@"
`;

  yield* fs.makeDirectory(binDirectory, { recursive: true });
  yield* fs.writeFileString(launcherPath, launcher, { mode: 0o755 });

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
