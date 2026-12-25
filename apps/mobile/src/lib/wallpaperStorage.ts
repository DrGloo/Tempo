import { THEME_BACKGROUND_VIDEO_MAX_BYTES } from "@drgloo/contracts/assets";
import * as Schema from "effect/Schema";
import { msg } from "gt-react-native";

import { m } from "../i18n/messages";
import type { WallpaperFileSource, WallpaperSource } from "./wallpaperPreferences";

const WALLPAPER_DIRECTORY = "wallpaper";

export class WallpaperTooLargeError extends Schema.TaggedError<WallpaperTooLargeError>()(
  "WallpaperTooLargeError",
  {
    maxBytes: Schema.Number,
    message: Schema.String,
  },
) {
  static forLimit(maxBytes: number = THEME_BACKGROUND_VIDEO_MAX_BYTES) {
    return new WallpaperTooLargeError({
      maxBytes,
      message: m(
        msg("Videos must be {mb} MB or smaller.", {
          mb: Math.round(maxBytes / (1024 * 1024)),
        }),
      ),
    });
  }
}

function extensionForMimeType(mimeType: string, fallbackName: string): string {
  const fromName = fallbackName.includes(".")
    ? fallbackName.slice(fallbackName.lastIndexOf("."))
    : "";
  if (fromName.length > 1 && fromName.length <= 8) return fromName.toLowerCase();
  if (mimeType === "image/jpeg") return ".jpg";
  if (mimeType === "image/png") return ".png";
  if (mimeType === "image/webp") return ".webp";
  if (mimeType === "image/gif") return ".gif";
  if (mimeType === "image/heic" || mimeType === "image/heif") return ".heic";
  if (mimeType === "video/mp4") return ".mp4";
  if (mimeType === "video/webm") return ".webm";
  if (mimeType === "video/quicktime") return ".mov";
  return mimeType.startsWith("video/") ? ".mp4" : ".bin";
}

function safeFileStem(name: string): string {
  const stem = name.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "_");
  return stem.slice(0, 48) || "wallpaper";
}

async function wallpaperDirectoryUri(): Promise<string> {
  const { Directory, Paths } = await import("expo-file-system");
  const directory = new Directory(Paths.document, WALLPAPER_DIRECTORY);
  directory.create({ idempotent: true, intermediates: true });
  return directory.uri;
}

export async function resolveWallpaperFileUri(fileName: string): Promise<string> {
  const { Directory, File, Paths } = await import("expo-file-system");
  return new File(new Directory(Paths.document, WALLPAPER_DIRECTORY), fileName).uri;
}

async function deleteWallpaperFile(fileName: string): Promise<void> {
  const { Directory, File, Paths } = await import("expo-file-system");
  const file = new File(new Directory(Paths.document, WALLPAPER_DIRECTORY), fileName);
  if (file.exists) file.delete();
}

export async function deleteWallpaperSourceFile(source: WallpaperSource | null): Promise<void> {
  if (source?.kind !== "file") return;
  await deleteWallpaperFile(source.fileName);
}

export async function persistWallpaperFile(input: {
  readonly uri: string;
  readonly mimeType: string;
  readonly name?: string | null;
  readonly sizeBytes?: number | null;
  readonly previous?: WallpaperSource | null;
}): Promise<WallpaperFileSource> {
  const mimeType = input.mimeType.toLowerCase();
  const isVideo = mimeType.startsWith("video/");
  const reportedSize = input.sizeBytes;

  if (
    isVideo &&
    typeof reportedSize === "number" &&
    reportedSize > THEME_BACKGROUND_VIDEO_MAX_BYTES
  ) {
    throw WallpaperTooLargeError.forLimit();
  }

  await wallpaperDirectoryUri();
  const { Directory, File, Paths } = await import("expo-file-system");
  const directory = new Directory(Paths.document, WALLPAPER_DIRECTORY);
  const extension = extensionForMimeType(mimeType, input.name ?? "");
  const fileName = `${Date.now()}-${safeFileStem(input.name ?? "wallpaper")}${extension}`;
  const destination = new File(directory, fileName);
  const source = new File(input.uri);
  source.copy(destination);

  if (isVideo) {
    const size = destination.size;
    if (typeof size === "number" && size > THEME_BACKGROUND_VIDEO_MAX_BYTES) {
      destination.delete();
      throw WallpaperTooLargeError.forLimit();
    }
  }

  if (input.previous?.kind === "file") {
    await deleteWallpaperFile(input.previous.fileName);
  }

  return { kind: "file", fileName, mimeType };
}
