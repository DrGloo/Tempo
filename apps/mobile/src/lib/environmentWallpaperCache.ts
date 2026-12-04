import { refreshAssetUrl } from "../state/assets";
import type { ResolvedWallpaperMedia } from "./wallpaperMedia";
import type { WallpaperEnvironmentSource, WallpaperMediaKind } from "./wallpaperPreferences";

const CACHE_DIRECTORY = "environment-wallpaper";

const MEDIA_FORMATS: ReadonlyArray<{
  readonly extension: string;
  readonly kind: WallpaperMediaKind;
}> = [
  { extension: ".webp", kind: "image" },
  { extension: ".png", kind: "image" },
  { extension: ".jpg", kind: "image" },
  { extension: ".gif", kind: "image" },
  { extension: ".mp4", kind: "video" },
  { extension: ".webm", kind: "video" },
];

export function detectWallpaperMediaFormat(
  bytes: Uint8Array,
): { readonly extension: string; readonly kind: WallpaperMediaKind } | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { extension: ".png", kind: "image" };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { extension: ".jpg", kind: "image" };
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return { extension: ".gif", kind: "image" };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { extension: ".webp", kind: "image" };
  }
  if (
    bytes.length >= 8 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return { extension: ".mp4", kind: "video" };
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return { extension: ".webm", kind: "video" };
  }
  return null;
}

function sanitizeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 48) || "item";
}

function cacheThemePrefix(source: Pick<WallpaperEnvironmentSource, "environmentId" | "themeId">) {
  return `${sanitizeSegment(source.environmentId)}--${sanitizeSegment(source.themeId)}--`;
}

function cacheKeyFor(source: WallpaperEnvironmentSource): string {
  return `${cacheThemePrefix(source)}${sanitizeSegment(source.revision)}`;
}

const inFlight = new Map<string, Promise<ResolvedWallpaperMedia | null>>();

export function resetEnvironmentWallpaperCacheInFlightForTest(): void {
  inFlight.clear();
}

export async function resolveEnvironmentWallpaperMedia(
  source: WallpaperEnvironmentSource,
  signal?: AbortSignal,
): Promise<ResolvedWallpaperMedia | null> {
  if (signal?.aborted) return null;
  const { Directory, File, FileMode, Paths } = await import("expo-file-system");
  const directory = new Directory(Paths.cache, CACHE_DIRECTORY);
  directory.create({ idempotent: true, intermediates: true });

  const key = cacheKeyFor(source);
  for (const format of MEDIA_FORMATS) {
    const existing = new File(directory, `${key}${format.extension}`);
    if (existing.exists) {
      return { kind: format.kind, uri: existing.uri, posterUri: null };
    }
  }

  const existingTask = inFlight.get(key);
  if (existingTask !== undefined) return existingTask;

  const task = (async (): Promise<ResolvedWallpaperMedia | null> => {
    const url = await refreshAssetUrl(
      source.environmentId,
      { _tag: "environment-theme-background", themeId: source.themeId },
      signal,
    ).catch(() => null);
    if (url === null || signal?.aborted) return null;

    const tempFile = new File(directory, `${key}.tmp-${Date.now()}`);
    try {
      await File.downloadFileAsync(url, tempFile, signal ? { signal } : undefined);
      if (signal?.aborted) return null;

      const handle = tempFile.open(FileMode.ReadOnly);
      let header: Uint8Array;
      try {
        header = await handle.readBytes(12);
      } finally {
        handle.close();
      }

      const format = detectWallpaperMediaFormat(header);
      if (format === null) return null;

      const destination = new File(directory, `${key}${format.extension}`);
      if (destination.exists) destination.delete();
      tempFile.move(destination);

      // Remove older cached revisions for the same environment theme.
      const prefix = cacheThemePrefix(source);
      const keepName = `${key}${format.extension}`;
      try {
        for (const entry of directory.list()) {
          if (entry instanceof File && entry.name.startsWith(prefix) && entry.name !== keepName) {
            entry.delete();
          }
        }
      } catch {
        // Best-effort cache pruning.
      }

      return { kind: format.kind, uri: destination.uri, posterUri: null };
    } catch {
      return null;
    } finally {
      try {
        if (tempFile.exists) tempFile.delete();
      } catch {}
    }
  })().finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, task);
  return task;
}
