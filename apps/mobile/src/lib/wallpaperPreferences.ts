import {
  MAX_BACKGROUND_DIM,
  MIN_BACKGROUND_DIM,
  type EnvironmentId,
  type ServerConfig,
} from "@drgloo/contracts";
import { themeBackgroundLoopMetaById } from "@drgloo/theme-background-loops";

export const DEFAULT_WALLPAPER_ANIMATE = false;
export const DEFAULT_WALLPAPER_DIM = 0;
export const MIN_WALLPAPER_DIM = MIN_BACKGROUND_DIM;
export const MAX_WALLPAPER_DIM = MAX_BACKGROUND_DIM;

export type WallpaperFileSource = {
  readonly kind: "file";
  readonly fileName: string;
  readonly mimeType: string;
};

export type WallpaperGallerySource = {
  readonly kind: "gallery";
  readonly id: string;
};

/** Explicitly hides any synced environment background on this device. */
export type WallpaperNoneSource = {
  readonly kind: "none";
};

export type WallpaperEnvironmentSource = {
  readonly kind: "environment";
  readonly environmentId: EnvironmentId;
  readonly themeId: string;
  readonly revision: string;
};

export type WallpaperSource = WallpaperFileSource | WallpaperGallerySource | WallpaperNoneSource;

export type EffectiveWallpaperSource =
  | WallpaperFileSource
  | WallpaperGallerySource
  | WallpaperEnvironmentSource;

export type WallpaperMediaKind = "image" | "video";

export interface WallpaperPreferences {
  readonly wallpaper: WallpaperSource | null;
  readonly wallpaperAnimate: boolean;
  readonly wallpaperDim: number;
}

export function normalizeWallpaperDim(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_WALLPAPER_DIM;
  return Math.min(MAX_WALLPAPER_DIM, Math.max(MIN_WALLPAPER_DIM, Math.round(value)));
}

export function normalizeWallpaperAnimate(value: boolean | null | undefined): boolean {
  return value === true;
}

function isKnownGalleryWallpaperId(id: string): boolean {
  return themeBackgroundLoopMetaById(id) !== undefined;
}

export function normalizeWallpaperSource(value: unknown): WallpaperSource | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.kind === "none") {
    return { kind: "none" };
  }
  if (
    record.kind === "gallery" &&
    typeof record.id === "string" &&
    isKnownGalleryWallpaperId(record.id)
  ) {
    return { kind: "gallery", id: record.id };
  }
  if (
    record.kind === "file" &&
    typeof record.fileName === "string" &&
    record.fileName.length > 0 &&
    typeof record.mimeType === "string" &&
    record.mimeType.length > 0
  ) {
    return { kind: "file", fileName: record.fileName, mimeType: record.mimeType };
  }
  return null;
}

export function resolveWallpaperPreferences(
  stored: {
    readonly wallpaper?: unknown;
    readonly wallpaperAnimate?: boolean | null;
    readonly wallpaperDim?: number | null;
  } | null,
): WallpaperPreferences {
  return {
    wallpaper: normalizeWallpaperSource(stored?.wallpaper),
    wallpaperAnimate: normalizeWallpaperAnimate(stored?.wallpaperAnimate),
    wallpaperDim: normalizeWallpaperDim(stored?.wallpaperDim),
  };
}

export function resolveSyncedEnvironmentWallpaper(
  configs: ReadonlyMap<EnvironmentId, Pick<ServerConfig, "settings" | "environmentThemes">>,
): WallpaperEnvironmentSource | null {
  for (const [environmentId, config] of configs) {
    const defaultTheme = config.settings?.defaultTheme ?? "";
    if (defaultTheme.length === 0) continue;
    const theme = config.environmentThemes?.find((entry) => entry.id === defaultTheme);
    if (theme?.background === undefined) continue;
    return {
      kind: "environment",
      environmentId,
      themeId: theme.id,
      revision: theme.background,
    };
  }
  return null;
}

export function resolveEffectiveWallpaper(
  stored: WallpaperSource | null,
  synced: WallpaperEnvironmentSource | null,
): EffectiveWallpaperSource | null {
  if (stored === null) return synced;
  if (stored.kind === "none") return null;
  return stored;
}

export function wallpaperMediaKind(
  source: WallpaperFileSource | WallpaperGallerySource,
): WallpaperMediaKind {
  if (source.kind === "gallery") return "video";
  return source.mimeType.startsWith("video/") ? "video" : "image";
}
