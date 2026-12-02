import { describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_WALLPAPER_ANIMATE,
  DEFAULT_WALLPAPER_DIM,
  normalizeWallpaperSource,
  resolveWallpaperPreferences,
} from "./wallpaperPreferences";

describe("wallpaperPreferences", () => {
  it("defaults animate off and dim to 0 when keys are missing", () => {
    expect(resolveWallpaperPreferences(null)).toEqual({
      wallpaper: null,
      wallpaperAnimate: DEFAULT_WALLPAPER_ANIMATE,
      wallpaperDim: DEFAULT_WALLPAPER_DIM,
    });
    expect(resolveWallpaperPreferences({})).toEqual({
      wallpaper: null,
      wallpaperAnimate: false,
      wallpaperDim: 0,
    });
  });

  it("keeps a stored file wallpaper and clamps dim", () => {
    const wallpaper = {
      kind: "file" as const,
      fileName: "123-wallpaper.jpg",
      mimeType: "image/jpeg",
    };
    expect(
      resolveWallpaperPreferences({
        wallpaper,
        wallpaperAnimate: true,
        wallpaperDim: 120,
      }),
    ).toEqual({
      wallpaper,
      wallpaperAnimate: true,
      wallpaperDim: 80,
    });
  });

  it("accepts known gallery ids and rejects unknown ones", () => {
    expect(normalizeWallpaperSource({ kind: "gallery", id: "aurora" })).toEqual({
      kind: "gallery",
      id: "aurora",
    });
    expect(normalizeWallpaperSource({ kind: "gallery", id: "not-a-loop" })).toBeNull();
  });

  it("treats an explicit null wallpaper as cleared", () => {
    expect(resolveWallpaperPreferences({ wallpaper: null }).wallpaper).toBeNull();
  });
});
