export type WallpaperPlayStateInput = {
  readonly hasWallpaper: boolean;
  readonly animate: boolean;
  readonly reduceMotion: boolean;
  readonly appForeground: boolean;
  readonly navigationFocused: boolean;
  readonly lowPowerMode: boolean;
};

/** Wallpaper motion plays only when every pause condition is clear. */
export function shouldPlayWallpaper(input: WallpaperPlayStateInput): boolean {
  return (
    input.hasWallpaper &&
    input.animate &&
    !input.reduceMotion &&
    input.appForeground &&
    input.navigationFocused &&
    !input.lowPowerMode
  );
}
