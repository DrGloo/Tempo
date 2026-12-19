import * as NodeModule from "node:module";
import * as NodeURL from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { macOfficeUnpackPatterns } from "./mac-update-assets.ts";

it.layer(NodeServices.layer)("macOfficeUnpackPatterns", (it) => {
  it.effect("unpacks only assets whose bytes come from an Office package", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = path.resolve(import.meta.dirname, "../..");
      const xlsx = NodeModule.findPackageJSON(
        "@betteroffice/xlsx",
        NodeURL.pathToFileURL(path.join(repoRoot, "apps/web/package.json")),
      )!;
      const stageAppDir = yield* fs.makeTempDirectoryScoped({ prefix: "tempo-mac-office-test-" });
      const assets = path.join(stageAppDir, "apps/server/dist/client/assets");
      yield* fs.makeDirectory(assets, { recursive: true });
      yield* fs.copyFile(
        path.join(path.dirname(xlsx), "dist/generated/xlsx_wasm_bg.wasm"),
        path.join(assets, "xlsx_wasm_bg-abc123.wasm"),
      );
      yield* fs.writeFileString(path.join(assets, "app-def456.wasm"), "not an Office engine");

      assert.deepStrictEqual(yield* macOfficeUnpackPatterns(repoRoot, stageAppDir), [
        "apps/server/dist/client/assets/xlsx_wasm_bg-abc123.wasm",
      ]);
    }).pipe(Effect.scoped),
  );
});
