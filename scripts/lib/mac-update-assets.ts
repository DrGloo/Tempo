import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodeURL from "node:url";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

const clientAssets = "apps/server/dist/client/assets";
// Fonts and Office engines; the name check also keeps glob characters out of asarUnpack.
const officeAsset = /^[\w.-]+\.(?:zst|wasm)$/;

class OfficePackageResolutionError extends Schema.TaggedError<OfficePackageResolutionError>()(
  "OfficePackageResolutionError",
  { cause: Schema.Defect() },
) {}

export const macOfficeUnpackPatterns = Effect.fn("macOfficeUnpackPatterns")(function* (
  repoRoot: string,
  stageAppDir: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const digest = yield* Digest.Digest;
  const packageRoots = yield* Effect.try({
    try: () => {
      // Office packages export neither package.json nor a require entry; find their roots directly.
      const web = NodeURL.pathToFileURL(path.join(repoRoot, "apps/web/package.json"));
      const root = (name: string, base: URL | string = web) => {
        const manifest = NodeModule.findPackageJSON(`@betteroffice/${name}`, base);
        if (manifest === undefined) throw new Error(`@betteroffice/${name} is not installed.`);
        // pnpm links packages; their own dependencies resolve only from the real path.
        return NodeFS.realpathSync(manifest);
      };
      const fonts = root("fonts");
      const fontsManifest: { dependencies?: Record<string, string> } = JSON.parse(
        NodeFS.readFileSync(fonts, "utf8"),
      );
      // Newer font packages move the Latin fonts into a dependency.
      const latin = fontsManifest.dependencies?.["@betteroffice/fonts-latin"]
        ? [root("fonts-latin", NodeURL.pathToFileURL(fonts))]
        : [];
      return [
        fonts,
        ...latin,
        ...["fonts-cjk", "docx", "pptx", "xlsx"].map((name) => root(name)),
      ].map((file) => path.dirname(file));
    },
    catch: (cause) => new OfficePackageResolutionError({ cause }),
  });
  const sources = new Set<string>();
  for (const root of packageRoots) {
    for (const name of yield* fs.readDirectory(root, { recursive: true })) {
      if (officeAsset.test(path.basename(name))) {
        sources.add(
          yield* digest.digestHex(Digest.sha256, yield* fs.readFile(path.join(root, name))),
        );
      }
    }
  }
  const assets = path.join(stageAppDir, clientAssets);
  const patterns: string[] = [];
  // The main Vite manifest omits worker assets. Match the shipped bytes to the installed packages.
  for (const entry of yield* fs.readDirectoryEntries(assets)) {
    if (entry.type !== "File" || !officeAsset.test(entry.name)) continue;
    const bytes = yield* fs.readFile(path.join(assets, entry.name));
    if (sources.has(yield* digest.digestHex(Digest.sha256, bytes)))
      patterns.push(`${clientAssets}/${entry.name}`);
  }
  return patterns.sort();
}, Effect.provide(Digest.layerWebCrypto));
