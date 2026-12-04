import { Image } from "react-native";

import { resolveEnvironmentWallpaperMedia } from "./environmentWallpaperCache";
import { galleryWallpaperFileUri, galleryWallpaperPosterUri } from "./wallpaperGalleryAssets";
import { wallpaperMediaKind, type EffectiveWallpaperSource } from "./wallpaperPreferences";
import { resolveWallpaperFileUri } from "./wallpaperStorage";

export type ResolvedWallpaperMedia = {
  readonly kind: "image" | "video";
  readonly uri: string;
  readonly posterUri: string | null;
};

function resolveBundledAssetUri(asset: string | number): string | null {
  if (typeof asset === "number") {
    return Image.resolveAssetSource(asset)?.uri ?? null;
  }
  const asNumber = Number(asset);
  if (Number.isFinite(asNumber) && String(asNumber) === asset) {
    return Image.resolveAssetSource(asNumber)?.uri ?? null;
  }
  return asset;
}

export async function resolveWallpaperMedia(
  source: EffectiveWallpaperSource,
  signal?: AbortSignal,
): Promise<ResolvedWallpaperMedia | null> {
  if (source.kind === "environment") {
    return resolveEnvironmentWallpaperMedia(source, signal);
  }

  if (source.kind === "gallery") {
    const file = galleryWallpaperFileUri(source.id);
    const poster = galleryWallpaperPosterUri(source.id);
    if (file === null) return null;
    const uri = resolveBundledAssetUri(file);
    if (uri === null) return null;
    return {
      kind: "video",
      uri,
      posterUri: poster === null ? null : resolveBundledAssetUri(poster),
    };
  }

  const uri = await resolveWallpaperFileUri(source.fileName);
  return {
    kind: wallpaperMediaKind(source),
    uri,
    posterUri: null,
  };
}
