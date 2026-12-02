import {
  THEME_BACKGROUND_LOOP_META,
  type ThemeBackgroundLoopMeta,
} from "@drgloo/theme-background-loops";

export type WallpaperGalleryLoop = ThemeBackgroundLoopMeta & {
  readonly fileUrl: string | number;
  readonly posterUrl: string | number;
};

const ASSET_URLS: Record<string, { readonly fileUrl: number; readonly posterUrl: number }> = {
  aurora: {
    fileUrl: require("@drgloo/theme-background-loops/assets/aurora.mp4"),
    posterUrl: require("@drgloo/theme-background-loops/assets/aurora.poster.png"),
  },
  mist: {
    fileUrl: require("@drgloo/theme-background-loops/assets/mist.mp4"),
    posterUrl: require("@drgloo/theme-background-loops/assets/mist.poster.png"),
  },
  pulse: {
    fileUrl: require("@drgloo/theme-background-loops/assets/pulse.mp4"),
    posterUrl: require("@drgloo/theme-background-loops/assets/pulse.poster.png"),
  },
  dune: {
    fileUrl: require("@drgloo/theme-background-loops/assets/dune.mp4"),
    posterUrl: require("@drgloo/theme-background-loops/assets/dune.poster.png"),
  },
};

export const THEME_BACKGROUND_LOOPS: ReadonlyArray<WallpaperGalleryLoop> =
  THEME_BACKGROUND_LOOP_META.map((meta) => {
    const assets = ASSET_URLS[meta.id];
    if (assets === undefined) {
      throw new Error(`Missing gallery assets for ${meta.id}`);
    }
    return { ...meta, ...assets };
  });

export function wallpaperGalleryLoopById(id: string): WallpaperGalleryLoop | undefined {
  return THEME_BACKGROUND_LOOPS.find((loop) => loop.id === id);
}

export function galleryWallpaperPosterUri(id: string): string | number | null {
  return wallpaperGalleryLoopById(id)?.posterUrl ?? null;
}

export function galleryWallpaperFileUri(id: string): string | number | null {
  return wallpaperGalleryLoopById(id)?.fileUrl ?? null;
}
