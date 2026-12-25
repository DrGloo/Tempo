import {
  THEME_BACKGROUND_MIME_TYPES,
  THEME_BACKGROUND_UPLOAD_URL_TTL_MS,
  ThemeBackgroundRefusedError,
  themeBackgroundMaxBytes,
  type ThemeBackgroundCreateUploadUrlInput,
  AttachmentUploadSigningKeyError,
} from "@drgloo/contracts/assets";
import { EnvironmentThemeId } from "@drgloo/contracts/server";
import * as Clock from "effect/Clock";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";

import { base64UrlDecodeUtf8, base64UrlEncode } from "../auth/utils.ts";
import * as ServerConfig from "../config.ts";
import * as EnvironmentTheme from "../environmentTheme.ts";
import * as AssetSigner from "./AssetSigner.ts";

export const THEME_BACKGROUND_UPLOAD_ROUTE_PREFIX = "/api/themes/background/upload";

const MIME_TO_EXTENSION = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
} as const satisfies Record<(typeof THEME_BACKGROUND_MIME_TYPES)[number], string>;

const ThemeBackgroundUploadClaims = Schema.Struct({
  version: Schema.Literal(1),
  kind: Schema.Literal("theme-background-upload"),
  themeId: EnvironmentThemeId,
  mimeType: Schema.Literals(THEME_BACKGROUND_MIME_TYPES),
  sizeBytes: Schema.Number,
  expiresAt: Schema.Number,
});
export type ThemeBackgroundUploadClaims = typeof ThemeBackgroundUploadClaims.Type;

const claimsJson = Schema.fromJsonString(ThemeBackgroundUploadClaims);
const decodeClaimsJson = Schema.decodeUnknownOption(claimsJson);
const encodeClaimsJson = Schema.encodeSync(claimsJson);

function decodeClaims(encodedPayload: string): ThemeBackgroundUploadClaims | null {
  try {
    return Option.getOrNull(decodeClaimsJson(base64UrlDecodeUtf8(encodedPayload)));
  } catch {
    return null;
  }
}

const SIGNATURE_BYTES = 12;

const hasMediaSignature = (mimeType: ThemeBackgroundUploadClaims["mimeType"], head: Uint8Array) => {
  const startsWith = (offset: number, bytes: ReadonlyArray<number>) =>
    bytes.every((byte, index) => head[offset + index] === byte);
  switch (mimeType) {
    case "image/jpeg":
      return startsWith(0, [0xff, 0xd8, 0xff]);
    case "image/png":
      return startsWith(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/webp":
      return startsWith(0, [0x52, 0x49, 0x46, 0x46]) && startsWith(8, [0x57, 0x45, 0x42, 0x50]);
    case "image/gif":
      return (
        startsWith(0, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
        startsWith(0, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
      );
    case "video/mp4":
      // ISO BMFF: a 4-byte size, then the "ftyp" box type at offset 4.
      return startsWith(4, [0x66, 0x74, 0x79, 0x70]);
    case "video/webm":
      // EBML header magic.
      return startsWith(0, [0x1a, 0x45, 0xdf, 0xa3]);
  }
};

// The published list excludes files the watcher ignores, so an invalid theme gets no image.
const isPublishedTheme = Effect.fn("ThemeBackgroundUpload.isPublished")(function* (
  themeId: string,
) {
  const environmentTheme = yield* EnvironmentTheme.EnvironmentThemeService;
  const themes = yield* environmentTheme.current;
  return themes.some((theme) => theme.id === themeId);
});

const refuseUnpublished = (themeId: string) =>
  new ThemeBackgroundRefusedError({ themeId, problem: "is not a published theme." });

const removeBackgrounds = Effect.fn("ThemeBackgroundUpload.removeBackgrounds")(function* (
  themeId: string,
  keep?: string,
) {
  const config = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* Effect.forEach(EnvironmentTheme.THEME_BACKGROUND_EXTENSIONS, (extension) => {
    const candidate = path.join(config.environmentThemesDir, `${themeId}.${extension}`);
    return candidate === keep ? Effect.void : fileSystem.remove(candidate, { force: true });
  });
});

export const issueThemeBackgroundUploadUrl = Effect.fn("ThemeBackgroundUpload.issueUrl")(function* (
  input: ThemeBackgroundCreateUploadUrlInput,
) {
  if (!(yield* isPublishedTheme(input.themeId))) {
    return yield* refuseUnpublished(input.themeId);
  }
  if (input.sizeBytes > themeBackgroundMaxBytes(input.mimeType)) {
    return yield* new ThemeBackgroundRefusedError({
      themeId: input.themeId,
      problem: `background is larger than the ${themeBackgroundMaxBytes(input.mimeType)}-byte limit for ${input.mimeType}.`,
    });
  }

  const nowMs = yield* Clock.currentTimeMillis;
  const expiresAt = nowMs + THEME_BACKGROUND_UPLOAD_URL_TTL_MS;
  const encodedPayload = base64UrlEncode(
    encodeClaimsJson({
      version: 1,
      kind: "theme-background-upload",
      themeId: input.themeId,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      expiresAt,
    }),
  );
  const signer = yield* AssetSigner.AssetSigner;
  const signature = yield* signer
    .sign(encodedPayload)
    .pipe(Effect.mapError((cause) => new AttachmentUploadSigningKeyError({ cause })));
  return {
    relativeUrl: `${THEME_BACKGROUND_UPLOAD_ROUTE_PREFIX}/${encodedPayload}.${signature}`,
    expiresAt,
  };
});

export const validateThemeBackgroundUploadToken = Effect.fn("ThemeBackgroundUpload.validateToken")(
  function* (token: string) {
    const [encodedPayload, signature, unexpectedSegment] = token.split(".");
    if (!encodedPayload || !signature || unexpectedSegment) return null;

    const signer = yield* AssetSigner.AssetSigner;
    const verified = yield* signer.verify(encodedPayload, signature).pipe(
      Effect.tapError((cause) =>
        Effect.logError("Failed to load the theme background upload signing key.", { cause }),
      ),
      Effect.orElseSucceed(() => false),
    );
    if (!verified) return null;

    const claims = decodeClaims(encodedPayload);
    if (!claims || claims.expiresAt <= (yield* Clock.currentTimeMillis)) return null;
    return claims;
  },
);

export type StoreThemeBackgroundResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly status: number; readonly detail: string };

export const storeThemeBackgroundUpload = Effect.fn("ThemeBackgroundUpload.store")(function* (
  claims: ThemeBackgroundUploadClaims,
  body: Uint8Array | HttpServerRequest.HttpServerRequest["stream"],
) {
  if (body instanceof Uint8Array && body.byteLength !== claims.sizeBytes) {
    return {
      ok: false,
      status: 400,
      detail: `Body was ${body.byteLength} bytes, expected ${claims.sizeBytes}.`,
    } satisfies StoreThemeBackgroundResult;
  }

  const config = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const environmentTheme = yield* EnvironmentTheme.EnvironmentThemeService;
  if (!(yield* isPublishedTheme(claims.themeId))) {
    return {
      ok: false,
      status: 404,
      detail: "Theme is not published.",
    } satisfies StoreThemeBackgroundResult;
  }

  const finalPath = path.join(
    config.environmentThemesDir,
    `${claims.themeId}.${MIME_TO_EXTENSION[claims.mimeType]}`,
  );
  const random = yield* SecureRandom.SecureRandom;
  const partId = yield* random.uuidV4();
  const partPath = `${finalPath}.${partId}.part`;

  let receivedBytes = 0;
  const bodyStream = body instanceof Uint8Array ? Stream.make(body) : body;
  return yield* Effect.gen(function* () {
    yield* Stream.run(
      bodyStream.pipe(
        Stream.takeWhile((chunk) => {
          receivedBytes += chunk.byteLength;
          return receivedBytes <= claims.sizeBytes;
        }),
      ),
      fileSystem.sink(partPath),
    );
    if (receivedBytes !== claims.sizeBytes) {
      return {
        ok: false,
        status: 400,
        detail: `Body was ${receivedBytes} bytes, expected ${claims.sizeBytes}.`,
      } satisfies StoreThemeBackgroundResult;
    }

    const head = yield* Effect.scoped(
      Effect.flatMap(fileSystem.open(partPath), (file) => file.readAlloc(SIGNATURE_BYTES)),
    );
    if (
      !hasMediaSignature(
        claims.mimeType,
        Option.getOrElse(head, () => new Uint8Array()),
      )
    ) {
      return {
        ok: false,
        status: 415,
        detail: `Body is not a ${claims.mimeType} file.`,
      } satisfies StoreThemeBackgroundResult;
    }

    // Rename first so a failed replace keeps the existing image.
    yield* fileSystem.rename(partPath, finalPath);
    yield* removeBackgrounds(claims.themeId, finalPath).pipe(
      Effect.catch((cause) =>
        Effect.logWarning("Failed to remove replaced theme backgrounds.", {
          themeId: claims.themeId,
          cause,
        }),
      ),
    );
    yield* environmentTheme.current;
    return { ok: true } satisfies StoreThemeBackgroundResult;
  }).pipe(
    Effect.catch((cause) =>
      Effect.logError("Failed to persist theme background upload.", {
        themeId: claims.themeId,
        cause,
      }).pipe(
        Effect.as({
          ok: false,
          status: 500,
          detail: "Failed to persist upload.",
        } satisfies StoreThemeBackgroundResult),
      ),
    ),
    Effect.ensuring(
      fileSystem.remove(partPath, { force: true }).pipe(Effect.orElseSucceed(() => undefined)),
    ),
  );
});

export const deleteThemeBackground = Effect.fn("ThemeBackgroundUpload.delete")(function* (
  themeId: string,
) {
  if (!(yield* isPublishedTheme(themeId))) {
    return yield* refuseUnpublished(themeId);
  }
  yield* removeBackgrounds(themeId).pipe(
    Effect.catch((cause) =>
      Effect.logError("Failed to delete theme background.", { themeId, cause }).pipe(
        Effect.andThen(
          new ThemeBackgroundRefusedError({ themeId, problem: "background could not be removed." }),
        ),
      ),
    ),
  );
  const environmentTheme = yield* EnvironmentTheme.EnvironmentThemeService;
  yield* environmentTheme.current;
});
