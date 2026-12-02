import { useIsFocused } from "@react-navigation/native";

import { useAppForeground, useReduceMotionEnabled } from "../../lib/appState";
import { useLowPowerMode } from "expo-battery";
import { shouldPlayWallpaper } from "../../lib/wallpaperPlayState";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";

export function useWallpaperPlayback(options?: { readonly focused?: boolean }) {
  const { wallpaper, wallpaperAnimate, wallpaperDim } = useAppearancePreferences();
  const navigationFocused = useIsFocused();
  const focused = options?.focused ?? navigationFocused;
  const reduceMotion = useReduceMotionEnabled();
  const appForeground = useAppForeground();
  const lowPowerMode = useLowPowerMode();
  const hasWallpaper = wallpaper !== null;
  const playing = shouldPlayWallpaper({
    hasWallpaper,
    animate: wallpaperAnimate,
    reduceMotion,
    appForeground,
    navigationFocused: focused,
    lowPowerMode,
  });

  return {
    wallpaper,
    wallpaperDim,
    hasWallpaper,
    playing,
  };
}
