// @effect-diagnostics anyUnknownInErrorContext:off - Effect CLI / Layer.build typing erases R/E through Command.run and test routers.
// @effect-diagnostics nodeBuiltinImport:off
import * as NodePath from "node:path";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as NetService from "@drgloo/shared/Net";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import { Command } from "effect/cli";

import { makeCli } from "../binCli.ts";

const layerCliRuntime = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer);
const runCli = (args: ReadonlyArray<string>) =>
  Command.runWith(makeCli(), { version: "0.0.0" })(args).pipe(Effect.provide(layerCliRuntime));

it.layer(layerCliRuntime)("tempo code CLI", (it) => {
  it.effect("prints help without starting a server", () =>
    Effect.gen(function* () {
      const exit = yield* runCli(["code", "--help"]).pipe(Effect.exit);
      assert.isTrue(Exit.isSuccess(exit));
    }),
  );

  it.effect("fails cleanly with --no-auto-start when no server is running", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "tempo-code-cli-" });
      const baseDir = NodePath.join(root, "state");

      const exit = yield* runCli([
        "code",
        root,
        "--base-dir",
        baseDir,
        "--no-auto-start",
        "--once",
        "--prompt",
        "hi",
      ]).pipe(Effect.exit);

      assert.isTrue(Exit.isFailure(exit));
    }),
  );
});
