import { BlurView } from "expo-blur";
import { Platform, StyleSheet, View, type ColorValue } from "react-native";

import { useAppearancePreferences } from "../../features/settings/appearance/AppearancePreferencesProvider";
import { themeColorWithAlpha } from "../../lib/mobileTheme";

export function GlassBackdrop(props: {
  readonly fallbackColor?: ColorValue;
  readonly colorScheme?: "light" | "dark";
}) {
  const { themeAppearance, themeVariables } = useAppearancePreferences();
  const isDarkMode = (props.colorScheme ?? themeAppearance) === "dark";
  const supportsBlur = Platform.OS === "ios";
  const hasExplicitColor = props.fallbackColor !== undefined;
  const color = props.fallbackColor ?? themeVariables["--color-glass-fallback"];
  // Without blur, a translucent fill lets text behind floating controls show through unblurred.
  const fillColor =
    hasExplicitColor || supportsBlur || typeof color !== "string"
      ? color
      : themeColorWithAlpha(color, 1);
  const colorStyle = { backgroundColor: fillColor };

  return (
    <>
      {supportsBlur ? (
        <BlurView
          pointerEvents="none"
          intensity={isDarkMode ? 72 : 88}
          tint={isDarkMode ? "dark" : "default"}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View
        pointerEvents="none"
        className={hasExplicitColor ? "absolute inset-0" : "absolute inset-0 bg-glass-fallback"}
        style={colorStyle}
      />
      {hasExplicitColor || !supportsBlur ? null : (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: isDarkMode
                ? "rgba(255, 255, 255, 0.05)"
                : "rgba(255, 255, 255, 0.22)",
            },
          ]}
        />
      )}
    </>
  );
}
