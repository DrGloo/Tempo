import {
  THEME_BACKGROUND_MAX_BYTES,
  THEME_BACKGROUND_VIDEO_MAX_BYTES,
  type ThemeBackgroundMimeType,
} from "@drgloo/contracts/assets";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { HttpRouter } from "effect/http";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as EnvironmentTheme from "../environmentTheme.ts";
import { layerThemeBackgroundUploadRoute } from "../http.ts";
import * as BuiltInDrivers from "../sourceControl/builtInDrivers.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import * as AssetSigner from "./AssetSigner.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectFaviconResolver from "../project/ProjectFaviconResolver.ts";
import * as WorkspacePaths from "../workspace/WorkspacePaths.ts";
import * as WorkspacePreviewRevisions from "./WorkspacePreviewRevisions.ts";
import { issueAssetUrl } from "./AssetAccess.ts";
import { issueAttachmentUploadUrl, validateAttachmentUploadToken } from "./AttachmentUpload.ts";
import {
  deleteThemeBackground,
  issueThemeBackgroundUploadUrl,
  storeThemeBackgroundUpload,
  THEME_BACKGROUND_UPLOAD_ROUTE_PREFIX,
  validateThemeBackgroundUploadToken,
} from "./ThemeBackgroundUpload.ts";

const layerTest = AssetSigner.layer.pipe(
  Layer.provideMerge(ServerSecretStore.layer),
  Layer.provideMerge(EnvironmentTheme.layer),
  Layer.provideMerge(Layer.mock(ServerSettingsService)({})),
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "tempo-theme-bg-" })),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

const layerAssetIssue = Layer.mergeAll(
  WorkspacePaths.layer,
  WorkspacePreviewRevisions.layer,
  Layer.mock(Orchestrator.OrchestratorV2)({}),
  Layer.mock(ProjectFaviconResolver.ProjectFaviconResolver)({}),
  // issueAssetUrl always requires drivers (source-control media branch), even for theme URLs.
  Layer.succeed(BuiltInDrivers.SourceControlDrivers, BuiltInDrivers.fromInstances([])),
);

const encoder = new TextEncoder();
const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (tail: string) => Uint8Array.from([...PNG_HEADER, ...encoder.encode(tail)]);
const jpeg = (tail: string) => Uint8Array.from([0xff, 0xd8, 0xff, ...encoder.encode(tail)]);
const webp = (tail: string) =>
  Uint8Array.from([...encoder.encode("RIFF"), 0, 0, 0, 0, ...encoder.encode("WEBP" + tail)]);
const gif87a = (tail: string) =>
  Uint8Array.from([...encoder.encode("GIF87a"), ...encoder.encode(tail)]);
const gif89a = (tail: string) =>
  Uint8Array.from([...encoder.encode("GIF89a"), ...encoder.encode(tail)]);
const mp4 = (tail: string) => {
  const brandAndTail = encoder.encode(`isom${tail}`);
  const bytes = new Uint8Array(8 + brandAndTail.byteLength);
  new DataView(bytes.buffer).setUint32(0, bytes.byteLength);
  bytes.set(encoder.encode("ftyp"), 4);
  bytes.set(brandAndTail, 8);
  return bytes;
};
const webm = (tail: string) => Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, ...encoder.encode(tail)]);

const seedTheme = Effect.fn("seedTheme")(function* (themeId: string, contents?: string) {
  const { environmentThemesDir } = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(environmentThemesDir, { recursive: true });
  yield* fs.writeFileString(
    path.join(environmentThemesDir, `${themeId}.json`),
    contents ??
      JSON.stringify({ name: "Look", appearance: "dark", canvas: "#111111", accent: "#abcdef" }),
  );
  return { themesDir: environmentThemesDir, fs, path };
});

const mint = Effect.fn("mint")(function* (
  mimeType: ThemeBackgroundMimeType,
  sizeBytes: number,
  themeId = "look",
) {
  const minted = yield* issueThemeBackgroundUploadUrl({ themeId, mimeType, sizeBytes });
  const token = minted.relativeUrl.slice(`${THEME_BACKGROUND_UPLOAD_ROUTE_PREFIX}/`.length);
  const claims = yield* validateThemeBackgroundUploadToken(token);
  if (!claims) return yield* Effect.die("minted token did not validate");
  return { token, claims, minted };
});

const upload = Effect.fn("upload")(function* (
  mimeType: ThemeBackgroundMimeType,
  bytes: Uint8Array,
) {
  const { claims } = yield* mint(mimeType, bytes.byteLength);
  return yield* storeThemeBackgroundUpload(claims, bytes);
});

describe("ThemeBackgroundUpload", () => {
  it.effect("refuses to mint or delete for a theme that is not published", () =>
    Effect.gen(function* () {
      const refused = yield* issueThemeBackgroundUploadUrl({
        themeId: "missing-theme",
        mimeType: "image/png",
        sizeBytes: 4,
      }).pipe(Effect.flip);
      expect(refused._tag).toBe("ThemeBackgroundRefusedError");
      expect(refused.message).toMatch(/not a published theme/);

      const deleted = yield* deleteThemeBackground("missing-theme").pipe(Effect.flip);
      expect(deleted._tag).toBe("ThemeBackgroundRefusedError");
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("treats an invalid theme file as unpublished", () =>
    Effect.gen(function* () {
      yield* seedTheme("broken", "{ not json");
      const refused = yield* issueThemeBackgroundUploadUrl({
        themeId: "broken",
        mimeType: "image/png",
        sizeBytes: 4,
      }).pipe(Effect.flip);
      expect(refused._tag).toBe("ThemeBackgroundRefusedError");
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("publishes uploads, replacements, and deletion to subscribers", () =>
    Effect.gen(function* () {
      const { themesDir, fs, path } = yield* seedTheme("look");
      yield* fs.writeFile(path.join(themesDir, "look.webp"), webp("old"));
      const service = yield* EnvironmentTheme.EnvironmentThemeService;
      const snapshots = yield* service.streamChanges.pipe(
        Stream.map((themes) => themes.find((theme) => theme.id === "look")?.background),
        Stream.toQueue({ capacity: "unbounded" }),
      );
      const initial = yield* Queue.take(snapshots);
      expect(initial).toBeDefined();

      const first = png("one!");
      expect(yield* upload("image/png", first)).toEqual({ ok: true });
      expect(Array.from(yield* fs.readFile(path.join(themesDir, "look.png")))).toEqual(
        Array.from(first),
      );
      expect(yield* fs.exists(path.join(themesDir, "look.webp"))).toBe(false);
      const afterUpload = yield* Queue.take(snapshots);
      expect(afterUpload).toBeDefined();
      expect(afterUpload).not.toBe(initial);

      expect(yield* upload("image/png", png("two!"))).toEqual({ ok: true });
      const afterReplace = yield* Queue.take(snapshots);
      expect(afterReplace).toBeDefined();
      expect(afterReplace).not.toBe(afterUpload);

      expect(yield* upload("image/jpeg", jpeg("jpg!"))).toEqual({ ok: true });
      expect(yield* fs.exists(path.join(themesDir, "look.png"))).toBe(false);
      expect(yield* fs.exists(path.join(themesDir, "look.jpg"))).toBe(true);
      expect(yield* Queue.take(snapshots)).toBeDefined();

      yield* deleteThemeBackground("look");
      expect(yield* Queue.take(snapshots)).toBeUndefined();
      expect(yield* fs.exists(path.join(themesDir, "look.jpg"))).toBe(false);
      expect(yield* fs.exists(path.join(themesDir, "look.json"))).toBe(true);
      expect(yield* fs.readDirectory(themesDir)).toEqual(["look.json"]);
    }).pipe(Effect.scoped, Effect.provide(layerTest)),
  );

  it.effect("keeps the existing image when the replacing rename fails", () =>
    Effect.gen(function* () {
      const { themesDir, fs, path } = yield* seedTheme("look");
      yield* fs.writeFile(path.join(themesDir, "look.webp"), webp("old"));
      const failing = {
        ...fs,
        rename: () =>
          Effect.fail(
            PlatformError.systemError({ _tag: "Unknown", module: "FileSystem", method: "rename" }),
          ),
      } satisfies FileSystem.FileSystem;
      const body = png("new!");
      const { claims } = yield* mint("image/png", body.byteLength);
      const stored = yield* storeThemeBackgroundUpload(claims, body).pipe(
        Effect.provideService(FileSystem.FileSystem, failing),
      );
      expect(stored).toMatchObject({ ok: false, status: 500 });
      expect(yield* fs.exists(path.join(themesDir, "look.webp"))).toBe(true);
      expect((yield* fs.readDirectory(themesDir)).toSorted()).toEqual(["look.json", "look.webp"]);
    }).pipe(Effect.provide(layerTest)),
  );

  describe("streamed bodies", () => {
    it.effect.each([
      { name: "shorter than claimed", chunks: [png("ab")], claimed: png("abcdef").byteLength },
      {
        name: "longer than claimed across chunks",
        chunks: [png("ab"), encoder.encode("cd"), encoder.encode("ef")],
        claimed: png("abcd").byteLength,
      },
      {
        name: "longer than claimed in one chunk",
        chunks: [png("abcdefgh")],
        claimed: png("ab").byteLength,
      },
      { name: "empty", chunks: [], claimed: png("ab").byteLength },
    ])("refuses a body $name and leaves the directory untouched", ({ chunks, claimed }) =>
      Effect.gen(function* () {
        const { themesDir, fs } = yield* seedTheme("look");
        const { claims } = yield* mint("image/png", claimed);
        const stored = yield* storeThemeBackgroundUpload(claims, Stream.fromIterable(chunks));
        expect(stored).toMatchObject({ ok: false, status: 400 });
        expect(yield* fs.readDirectory(themesDir)).toEqual(["look.json"]);
      }).pipe(Effect.provide(layerTest)),
    );

    it.effect("stores a body streamed in several chunks", () =>
      Effect.gen(function* () {
        const { themesDir, fs, path } = yield* seedTheme("look");
        const body = png("abcdef");
        const { claims } = yield* mint("image/png", body.byteLength);
        const stored = yield* storeThemeBackgroundUpload(
          claims,
          Stream.fromIterable([body.slice(0, 5), body.slice(5, 11), body.slice(11)]),
        );
        expect(stored).toEqual({ ok: true });
        expect(Array.from(yield* fs.readFile(path.join(themesDir, "look.png")))).toEqual(
          Array.from(body),
        );
      }).pipe(Effect.provide(layerTest)),
    );

    it.effect("refuses a Uint8Array whose length differs from the claim", () =>
      Effect.gen(function* () {
        yield* seedTheme("look");
        const { claims } = yield* mint("image/png", 64);
        const stored = yield* storeThemeBackgroundUpload(claims, png("short"));
        expect(stored).toMatchObject({ ok: false, status: 400 });
      }).pipe(Effect.provide(layerTest)),
    );
  });

  it.effect.each([
    { mimeType: "image/png", body: jpeg("not a png!") },
    { mimeType: "image/jpeg", body: png("not a jpeg") },
    { mimeType: "image/webp", body: encoder.encode("RIFF....WEBX1234") },
    { mimeType: "image/gif", body: png("not a gif!") },
    { mimeType: "image/gif", body: encoder.encode("GIF8Xa....") },
    { mimeType: "image/png", body: encoder.encode("<html><script>1</script></html>") },
    { mimeType: "video/mp4", body: png("not an mp4") },
    { mimeType: "video/webm", body: mp4("not webm") },
    { mimeType: "video/mp4", body: webm("not mp4") },
  ] as const)("refuses $mimeType bytes with the wrong signature", ({ mimeType, body }) =>
    Effect.gen(function* () {
      const { themesDir, fs, path } = yield* seedTheme("look");
      yield* fs.writeFile(path.join(themesDir, "look.png"), png("keep"));
      const stored = yield* upload(mimeType, body);
      expect(stored).toMatchObject({ ok: false, status: 415 });
      expect((yield* fs.readDirectory(themesDir)).toSorted()).toEqual(["look.json", "look.png"]);
      expect(Array.from(yield* fs.readFile(path.join(themesDir, "look.png")))).toEqual(
        Array.from(png("keep")),
      );
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("stores GIF uploads for both GIF87a and GIF89a signatures", () =>
    Effect.gen(function* () {
      const { themesDir, fs, path } = yield* seedTheme("look");
      const first = gif87a("old");
      expect(yield* upload("image/gif", first)).toEqual({ ok: true });
      expect(Array.from(yield* fs.readFile(path.join(themesDir, "look.gif")))).toEqual(
        Array.from(first),
      );
      expect((yield* fs.readDirectory(themesDir)).toSorted()).toEqual(["look.gif", "look.json"]);

      const second = gif89a("new!");
      expect(yield* upload("image/gif", second)).toEqual({ ok: true });
      expect(Array.from(yield* fs.readFile(path.join(themesDir, "look.gif")))).toEqual(
        Array.from(second),
      );
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("replaces a different extension with a GIF and the reverse, leaving one image", () =>
    Effect.gen(function* () {
      const { themesDir, fs, path } = yield* seedTheme("look");
      yield* fs.writeFile(path.join(themesDir, "look.webp"), webp("old"));

      const gifBody = gif89a("anim");
      expect(yield* upload("image/gif", gifBody)).toEqual({ ok: true });
      expect(yield* fs.exists(path.join(themesDir, "look.webp"))).toBe(false);
      expect(Array.from(yield* fs.readFile(path.join(themesDir, "look.gif")))).toEqual(
        Array.from(gifBody),
      );
      expect((yield* fs.readDirectory(themesDir)).toSorted()).toEqual(["look.gif", "look.json"]);

      const pngBody = png("still");
      expect(yield* upload("image/png", pngBody)).toEqual({ ok: true });
      expect(yield* fs.exists(path.join(themesDir, "look.gif"))).toBe(false);
      expect(Array.from(yield* fs.readFile(path.join(themesDir, "look.png")))).toEqual(
        Array.from(pngBody),
      );
      expect((yield* fs.readDirectory(themesDir)).toSorted()).toEqual(["look.json", "look.png"]);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("stores MP4 and WebM uploads and replaces each other and an image", () =>
    Effect.gen(function* () {
      const { themesDir, fs, path } = yield* seedTheme("look");
      yield* fs.writeFile(path.join(themesDir, "look.png"), png("still"));

      const mp4Body = mp4("loop");
      expect(yield* upload("video/mp4", mp4Body)).toEqual({ ok: true });
      expect(yield* fs.exists(path.join(themesDir, "look.png"))).toBe(false);
      expect(Array.from(yield* fs.readFile(path.join(themesDir, "look.mp4")))).toEqual(
        Array.from(mp4Body),
      );
      expect((yield* fs.readDirectory(themesDir)).toSorted()).toEqual(["look.json", "look.mp4"]);

      const webmBody = webm("alt");
      expect(yield* upload("video/webm", webmBody)).toEqual({ ok: true });
      expect(yield* fs.exists(path.join(themesDir, "look.mp4"))).toBe(false);
      expect(Array.from(yield* fs.readFile(path.join(themesDir, "look.webm")))).toEqual(
        Array.from(webmBody),
      );

      const pngBody = png("back");
      expect(yield* upload("image/png", pngBody)).toEqual({ ok: true });
      expect(yield* fs.exists(path.join(themesDir, "look.webm"))).toBe(false);
      expect(Array.from(yield* fs.readFile(path.join(themesDir, "look.png")))).toEqual(
        Array.from(pngBody),
      );
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("mints video uploads up to 64 MB and refuses larger videos and 20 MB images", () =>
    Effect.gen(function* () {
      yield* seedTheme("look");
      expect((yield* mint("video/mp4", THEME_BACKGROUND_VIDEO_MAX_BYTES)).claims.sizeBytes).toBe(
        THEME_BACKGROUND_VIDEO_MAX_BYTES,
      );
      expect((yield* mint("video/webm", THEME_BACKGROUND_VIDEO_MAX_BYTES)).claims.sizeBytes).toBe(
        THEME_BACKGROUND_VIDEO_MAX_BYTES,
      );

      const overVideo = yield* issueThemeBackgroundUploadUrl({
        themeId: "look",
        mimeType: "video/mp4",
        sizeBytes: THEME_BACKGROUND_VIDEO_MAX_BYTES + 1,
      }).pipe(Effect.flip);
      expect(overVideo._tag).toBe("ThemeBackgroundRefusedError");
      expect(overVideo.message).toMatch(/larger than the/);

      const overImage = yield* issueThemeBackgroundUploadUrl({
        themeId: "look",
        mimeType: "image/png",
        sizeBytes: THEME_BACKGROUND_MAX_BYTES + 1,
      }).pipe(Effect.flip);
      expect(overImage._tag).toBe("ThemeBackgroundRefusedError");

      const twentyMbImage = yield* issueThemeBackgroundUploadUrl({
        themeId: "look",
        mimeType: "image/jpeg",
        sizeBytes: 20 * 1024 * 1024,
      }).pipe(Effect.flip);
      expect(twentyMbImage._tag).toBe("ThemeBackgroundRefusedError");
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("refuses to store when the theme was removed after minting", () =>
    Effect.gen(function* () {
      const { themesDir, fs, path } = yield* seedTheme("look");
      const body = png("late");
      const { claims } = yield* mint("image/png", body.byteLength);
      yield* fs.remove(path.join(themesDir, "look.json"));
      const stored = yield* storeThemeBackgroundUpload(claims, body);
      expect(stored).toMatchObject({ ok: false, status: 404 });
      expect(yield* fs.readDirectory(themesDir)).toEqual([]);
    }).pipe(Effect.provide(layerTest)),
  );

  describe("tokens", () => {
    it.effect("rejects an expired token", () =>
      Effect.gen(function* () {
        yield* seedTheme("look");
        const { token, minted } = yield* mint("image/png", 4);
        yield* TestClock.setTime(minted.expiresAt + 1);
        expect(yield* validateThemeBackgroundUploadToken(token)).toBeNull();
      }).pipe(Effect.provide(layerTest)),
    );

    it.effect("rejects a tampered signature or payload", () =>
      Effect.gen(function* () {
        yield* seedTheme("look");
        const { token } = yield* mint("image/png", 4);
        const [payload, signature] = token.split(".") as [string, string];
        const flipped = `${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`;
        expect(yield* validateThemeBackgroundUploadToken(`${payload}.${flipped}`)).toBeNull();
        expect(yield* validateThemeBackgroundUploadToken(`${payload}x.${signature}`)).toBeNull();
        expect(
          yield* validateThemeBackgroundUploadToken(`${payload}.${signature}.extra`),
        ).toBeNull();
        expect(yield* validateThemeBackgroundUploadToken(payload)).toBeNull();
      }).pipe(Effect.provide(layerTest)),
    );

    it.effect("does not accept attachment-upload or asset-read tokens, nor the reverse", () =>
      Effect.gen(function* () {
        yield* seedTheme("look");
        const attachment = yield* issueAttachmentUploadUrl({
          name: "shot.png",
          mimeType: "image/png",
          sizeBytes: 4,
        });
        const attachmentToken = attachment.relativeUrl.split("/").at(-1)!;
        expect(yield* validateAttachmentUploadToken(attachmentToken)).not.toBeNull();
        expect(yield* validateThemeBackgroundUploadToken(attachmentToken)).toBeNull();

        const asset = yield* issueAssetUrl({
          resource: { _tag: "environment-theme-background", themeId: "look" },
        }).pipe(Effect.provide(layerAssetIssue));
        const assetToken = asset.relativeUrl.split("/")[3]!;
        expect(yield* validateThemeBackgroundUploadToken(assetToken)).toBeNull();

        const { token } = yield* mint("image/png", 4);
        expect(yield* validateAttachmentUploadToken(token)).toBeNull();
      }).pipe(Effect.provide(layerTest)),
    );
  });

  describe("upload route", () => {
    const withRoute = <A, E, R>(
      body: (
        send: (url: string, init?: RequestInit) => Effect.Effect<Response>,
      ) => Effect.Effect<A, E, R>,
    ) =>
      Effect.gen(function* () {
        const context = yield* Effect.context<
          | AssetSigner.AssetSigner
          | EnvironmentTheme.EnvironmentThemeService
          | ServerConfig.ServerConfig
          | FileSystem.FileSystem
          | Path.Path
        >();
        const { handler, dispose } = HttpRouter.toWebHandler(layerThemeBackgroundUploadRoute, {
          disableLogger: true,
        });
        yield* Effect.addFinalizer(() => Effect.promise(dispose));
        return yield* body((url, init) =>
          Effect.promise(() =>
            (handler as (request: Request, context: unknown) => Promise<Response>)(
              new Request(`http://localhost${url}`, init),
              context,
            ),
          ),
        );
      }).pipe(Effect.scoped);

    it.effect("stores a signed upload and refuses bad requests", () =>
      withRoute((send) =>
        Effect.gen(function* () {
          const { themesDir, fs, path } = yield* seedTheme("look");
          const body = png("route!");
          const { minted } = yield* mint("image/png", body.byteLength);

          const missing = yield* send(`${THEME_BACKGROUND_UPLOAD_ROUTE_PREFIX}/nope.nope`, {
            method: "POST",
            body,
          });
          expect(missing.status).toBe(404);

          const mismatched = yield* send(minted.relativeUrl, {
            method: "POST",
            body: png("route!!"),
          });
          expect(mismatched.status).toBe(400);

          const wrongKind = yield* send(minted.relativeUrl, {
            method: "POST",
            body: jpeg("x".repeat(11)),
          });
          expect(wrongKind.status).toBe(415);
          expect(yield* fs.exists(path.join(themesDir, "look.png"))).toBe(false);

          const accepted = yield* send(minted.relativeUrl, { method: "POST", body });
          expect(accepted.status).toBe(204);
          expect(Array.from(yield* fs.readFile(path.join(themesDir, "look.png")))).toEqual(
            Array.from(body),
          );
        }),
      ).pipe(Effect.provide(layerTest)),
    );
  });
});
