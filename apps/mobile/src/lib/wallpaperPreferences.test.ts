import { EnvironmentId } from "@drgloo/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_WALLPAPER_ANIMATE,
  DEFAULT_WALLPAPER_DIM,
  normalizeWallpaperSource,
  resolveEffectiveWallpaper,
  resolveSyncedEnvironmentWallpaper,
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

  it("normalizes an explicit none wallpaper", () => {
    expect(normalizeWallpaperSource({ kind: "none" })).toEqual({ kind: "none" });
  });

  it("resolves effective wallpaper precedence across synced, local, and hidden states", () => {
    const synced = {
      kind: "environment" as const,
      environmentId: EnvironmentId.make("env-1"),
      themeId: "frieren",
      revision: "rev-1",
    };
    const localFile = {
      kind: "file" as const,
      fileName: "local.jpg",
      mimeType: "image/jpeg",
    };

    expect(resolveEffectiveWallpaper(null, synced)).toEqual(synced);
    expect(resolveEffectiveWallpaper(null, null)).toBeNull();
    expect(resolveEffectiveWallpaper({ kind: "none" }, synced)).toBeNull();
    expect(resolveEffectiveWallpaper(localFile, synced)).toEqual(localFile);
  });

  it("picks the first paired environment whose active defaultTheme has a published background", () => {
    const envNoTheme = EnvironmentId.make("env-no-theme");
    const envNoBg = EnvironmentId.make("env-no-bg");
    const envWithBg = EnvironmentId.make("env-with-bg");
    const envSecond = EnvironmentId.make("env-second");

    const configs = new Map([
      [
        envNoTheme,
        {
          settings: { defaultTheme: "" },
          environmentThemes: [{ id: "nightfall", background: "rev-unused" }],
        },
      ],
      [
        envNoBg,
        {
          settings: { defaultTheme: "plain" },
          environmentThemes: [{ id: "plain" }],
        },
      ],
      [
        envWithBg,
        {
          settings: { defaultTheme: "frieren" },
          environmentThemes: [
            { id: "other", background: "rev-other" },
            { id: "frieren", background: "rev-123" },
          ],
        },
      ],
      [
        envSecond,
        {
          settings: { defaultTheme: "ocean" },
          environmentThemes: [{ id: "ocean", background: "rev-second" }],
        },
      ],
    ]) as unknown as Parameters<typeof resolveSyncedEnvironmentWallpaper>[0];

    expect(resolveSyncedEnvironmentWallpaper(configs)).toEqual({
      kind: "environment",
      environmentId: envWithBg,
      themeId: "frieren",
      revision: "rev-123",
    });
  });
});
