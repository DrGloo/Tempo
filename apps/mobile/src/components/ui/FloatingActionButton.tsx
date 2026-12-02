import { Pressable, View } from "react-native";
import type { FloatingActionButtonProps } from "./FloatingActionButton.types";
import { AppText } from "./AppText";
import { SymbolView } from "./AppSymbol";
import { cn } from "../../lib/cn";
import { GlassSurface } from "./GlassSurface";

export function FloatingActionButton(props: FloatingActionButtonProps) {
  const primary = props.tone === "primary";
  const content = (
    <>
      <SymbolView
        name={props.icon}
        size={24}
        tintColorClassName={primary ? "accent-primary-foreground" : "accent-secondary-foreground"}
      />
      {props.variant === "extended" && props.expanded !== false ? (
        <AppText
          textRole="footnote"
          className={cn(primary ? "text-primary-foreground" : "text-secondary-foreground")}
        >
          {props.label}
        </AppText>
      ) : null}
    </>
  );
  const pressable = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      className={cn(
        "min-h-14 min-w-14 flex-row items-center justify-center gap-2 rounded-2xl px-4",
        primary ? "bg-primary" : "bg-transparent",
        primary ? props.className : undefined,
      )}
      style={primary ? props.style : undefined}
    >
      {content}
    </Pressable>
  );
  if (primary) {
    return pressable;
  }
  return (
    <GlassSurface
      className={cn("self-start", props.className)}
      style={[{ borderRadius: 16 }, props.style]}
    >
      <View pointerEvents="box-none">{pressable}</View>
    </GlassSurface>
  );
}
