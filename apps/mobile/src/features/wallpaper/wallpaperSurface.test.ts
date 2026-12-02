import { describe, expect, it } from "vite-plus/test";

import {
  wallpaperBubbleColor,
  wallpaperScrimOpacity,
  wallpaperSurfaceBackground,
  wallpaperSurfaceClassName,
} from "./wallpaperSurface";

describe("wallpaperSurface", () => {
  it("leaves opaque surfaces unchanged when no wallpaper is set", () => {
    expect(wallpaperSurfaceBackground(false, "#101010")).toBe("#101010");
    expect(wallpaperSurfaceClassName(false, "bg-screen")).toBe("bg-screen");
    expect(wallpaperBubbleColor(false, "#224466")).toBe("#224466");
  });

  it("clears screen fills and softens bubbles while a wallpaper is set", () => {
    expect(wallpaperSurfaceBackground(true, "#101010")).toBe("transparent");
    expect(wallpaperSurfaceClassName(true, "bg-screen")).toBeUndefined();
    expect(wallpaperBubbleColor(true, "#224466")).toBe("rgba(34, 68, 102, 0.82)");
  });

  it("keeps a readability floor at dim 0 and reaches 0.75 at dim 80", () => {
    expect(wallpaperScrimOpacity(0)).toBeCloseTo(0.15);
    expect(wallpaperScrimOpacity(80)).toBeCloseTo(0.75);
    expect(wallpaperScrimOpacity(40)).toBeCloseTo(0.45);
  });
});
