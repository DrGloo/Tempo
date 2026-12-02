import { describe, expect, it } from "vite-plus/test";

import { shouldPlayWallpaper } from "./wallpaperPlayState";

const playing = {
  hasWallpaper: true,
  animate: true,
  reduceMotion: false,
  appForeground: true,
  navigationFocused: true,
  lowPowerMode: false,
} as const;

describe("shouldPlayWallpaper", () => {
  it("plays only when every pause condition is clear", () => {
    expect(shouldPlayWallpaper(playing)).toBe(true);
  });

  it("pauses when Animate is off", () => {
    expect(shouldPlayWallpaper({ ...playing, animate: false })).toBe(false);
  });

  it("pauses under Reduce Motion", () => {
    expect(shouldPlayWallpaper({ ...playing, reduceMotion: true })).toBe(false);
  });

  it("pauses while the app is backgrounded", () => {
    expect(shouldPlayWallpaper({ ...playing, appForeground: false })).toBe(false);
  });

  it("pauses when the screen is not focused", () => {
    expect(shouldPlayWallpaper({ ...playing, navigationFocused: false })).toBe(false);
  });

  it("pauses in Low Power Mode", () => {
    expect(shouldPlayWallpaper({ ...playing, lowPowerMode: true })).toBe(false);
  });

  it("does not play without a wallpaper", () => {
    expect(shouldPlayWallpaper({ ...playing, hasWallpaper: false })).toBe(false);
  });
});
