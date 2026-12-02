import { themeColorWithAlpha } from "../../lib/mobileTheme";

/** Screen / row fills go clear while a wallpaper is set so the layer shows through. */
export function wallpaperSurfaceBackground(
  wallpaperActive: boolean,
  opaqueColor: string,
): string | undefined {
  return wallpaperActive ? "transparent" : opaqueColor;
}

export function wallpaperSurfaceClassName(
  wallpaperActive: boolean,
  opaqueClassName: string,
): string | undefined {
  return wallpaperActive ? undefined : opaqueClassName;
}

/** Soften message bubbles over a wallpaper without losing their colour. */
export function wallpaperBubbleColor(wallpaperActive: boolean, color: string): string {
  return wallpaperActive ? themeColorWithAlpha(color, 0.82) : color;
}

/** Scrim opacity over the wallpaper: a readability floor plus Wallpaper dim. */
export function wallpaperScrimOpacity(dim: number): number {
  const clamped = Math.min(80, Math.max(0, dim));
  return 0.15 + (clamped / 80) * 0.6;
}
