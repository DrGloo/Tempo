import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { WallpaperLayer } from "./WallpaperLayer";
import { useWallpaperPlayback } from "./useWallpaperPlayback";

/** Absolute wallpaper behind a screen. Pass focused=false when the host is covered. */
export function WallpaperBackdrop(props?: { readonly focused?: boolean }) {
  const { wallpaper, wallpaperDim, hasWallpaper, playing } = useWallpaperPlayback(props);
  if (!hasWallpaper || wallpaper === null) return null;
  return <WallpaperLayer source={wallpaper} playing={playing} dim={wallpaperDim} />;
}

export function useWallpaperSurfaceActive(): boolean {
  return useAppearancePreferences().wallpaper !== null;
}
