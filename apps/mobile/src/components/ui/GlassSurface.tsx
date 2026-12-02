import { GlassView, isGlassEffectAPIAvailable } from "expo-glass-effect";
import type { ReactNode, Ref } from "react";
import {
  Platform,
  StyleSheet,
  View,
  type ColorValue,
  type ViewInstance,
  type ViewProps,
  type ViewStyle,
} from "react-native";
import { withUniwind } from "uniwind";

import { MOBILE_SHAPE } from "../../lib/designTokens";
import { cn } from "../../lib/cn";
import { useAppearancePreferences } from "../../features/settings/appearance/AppearancePreferencesProvider";
import { GlassBackdrop } from "./GlassBackdrop";

// Explicit mappings keep the native glassEffectStyle enum out of style-array conversion.
const ThemedGlassView = withUniwind(GlassView, {
  style: { fromClassName: "className" },
  tintColor: { fromClassName: "tintColorClassName", styleProperty: "accentColor" },
});

interface GlassSurfaceProps extends ViewProps {
  readonly ref?: Ref<ViewInstance>;
  readonly children: ReactNode;
  readonly glassEffectStyle?: "clear" | "regular" | "none";
  // null leaves UIKit's material untinted instead of applying the theme tint.
  readonly tintColor?: ColorValue | null;
  readonly tintColorClassName?: string;
  readonly chrome?: "default" | "subtle" | "none";
  readonly colorScheme?: "light" | "dark";
  readonly isInteractive?: boolean;
  readonly fallbackColor?: ColorValue;
  readonly fallbackClassName?: string;
}

function glassElevation(isDarkMode: boolean): ViewStyle {
  if (Platform.OS === "android") {
    return { elevation: 10 };
  }
  return {
    boxShadow: [
      {
        offsetX: 0,
        offsetY: isDarkMode ? 12 : 10,
        blurRadius: isDarkMode ? 28 : 22,
        color: isDarkMode ? "rgba(0, 0, 0, 0.42)" : "rgba(0, 0, 0, 0.14)",
      },
      {
        offsetX: 0,
        offsetY: 2,
        blurRadius: 6,
        color: isDarkMode ? "rgba(0, 0, 0, 0.28)" : "rgba(0, 0, 0, 0.06)",
      },
    ],
  };
}

export function GlassSurface({
  ref,
  children,
  glassEffectStyle = "regular",
  chrome = "default",
  colorScheme,
  isInteractive,
  tintColor,
  tintColorClassName,
  fallbackColor,
  fallbackClassName,
  className,
  style,
  ...props
}: GlassSurfaceProps) {
  const { themeAppearance } = useAppearancePreferences();
  const resolvedScheme = colorScheme ?? (themeAppearance === "dark" ? "dark" : "light");
  const isDarkMode = resolvedScheme === "dark";
  const supportsGlass = Platform.OS === "ios" && isGlassEffectAPIAvailable();
  const hasBorder = chrome !== "none";
  const hasElevatedShadow = chrome === "default";
  const flatStyle = StyleSheet.flatten(style);
  const borderRadius =
    typeof flatStyle?.borderRadius === "number" ? flatStyle.borderRadius : MOBILE_SHAPE.glass;

  if (supportsGlass) {
    const glassStyle: ViewStyle = {
      borderRadius: MOBILE_SHAPE.glass,
      overflow: "hidden",
      ...(hasElevatedShadow ? glassElevation(isDarkMode) : null),
    };
    return (
      <ThemedGlassView
        {...props}
        ref={ref}
        className={cn(
          hasBorder
            ? "border border-border bg-glass-surface"
            : "border-0 border-transparent bg-transparent",
          className,
        )}
        glassEffectStyle={glassEffectStyle}
        isInteractive={isInteractive}
        tintColor={tintColor == null ? undefined : String(tintColor)}
        tintColorClassName={
          tintColorClassName ?? (tintColor === undefined ? "accent-glass-tint" : undefined)
        }
        colorScheme={resolvedScheme}
        style={[glassStyle, style]}
      >
        {children}
      </ThemedGlassView>
    );
  }

  const fallbackBorderColor = isDarkMode ? "rgba(255, 255, 255, 0.2)" : "rgba(0, 0, 0, 0.1)";
  const outerStyle: ViewStyle = {
    borderRadius: MOBILE_SHAPE.glass,
    overflow: hasElevatedShadow && Platform.OS === "ios" ? "visible" : "hidden",
    ...(hasElevatedShadow ? glassElevation(isDarkMode) : null),
    elevation: hasElevatedShadow && Platform.OS === "android" ? 10 : 0,
  };

  return (
    <View
      {...props}
      ref={ref}
      className={cn("border-0 border-transparent", fallbackClassName, className)}
      style={[outerStyle, style]}
    >
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { borderRadius, overflow: "hidden" }]}
      >
        <GlassBackdrop fallbackColor={fallbackColor} colorScheme={resolvedScheme} />
      </View>
      {children}
      {hasBorder ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: fallbackBorderColor,
            },
          ]}
        />
      ) : null}
    </View>
  );
}
