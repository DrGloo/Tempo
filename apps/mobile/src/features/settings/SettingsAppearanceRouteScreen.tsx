import { useAtomValue } from "@effect/atom-react";
import { ScoutColor, ScoutExpression } from "@drgloo/contracts/settings";
import { scoutColors, scoutExpressions } from "@drgloo/shared/scout";
import { ScoutIcon, TempoWordmark } from "../../components/TempoWordmark";
import { requireOptionalNativeModule } from "expo";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { useGT, useMessages } from "gt-react-native";
import {
  scoutAutoAtom,
  scoutColorAtom,
  scoutExpressionAtom,
  saveMobilePreferences,
  usageLimitsShowUsedAtom,
} from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSwitchRow } from "./components/SettingsSwitchRow";

import { AndroidNavigationAppearanceSection } from "./appearance/sections/AndroidNavigationAppearanceSection";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SettingsScreen } from "./components/SettingsScreen";
import { SettingsSection } from "./components/SettingsSection";
import { ChatPetAppearanceSection } from "./appearance/sections/ChatPetAppearanceSection";
import { CodeAppearanceSection } from "./appearance/sections/CodeAppearanceSection";
import { TerminalAppearanceSection } from "./appearance/sections/TerminalAppearanceSection";
import { TextAppearanceSection } from "./appearance/sections/TextAppearanceSection";
import { ThemeAppearanceSection } from "./appearance/sections/ThemeAppearanceSection";
import { ToolCallsAppearanceSection } from "./appearance/sections/ToolCallsAppearanceSection";
import { WallpaperAppearanceSection } from "./appearance/sections/WallpaperAppearanceSection";

export function SettingsAppearanceRouteScreen() {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const showUsed = useAtomValue(usageLimitsShowUsedAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);

  return (
    <SettingsScreen title={gt("Appearance")}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 18) + 18,
        }}
      >
        <ThemeAppearanceSection />
        <ScoutSettings />
        <ChatPetAppearanceSection />
        <WallpaperAppearanceSection />
        {Platform.OS === "android" ? <AndroidNavigationAppearanceSection /> : null}
        <TextAppearanceSection />
        <TerminalAppearanceSection />
        <CodeAppearanceSection />
        <ToolCallsAppearanceSection />
        <SettingsSection>
          <SettingsSwitchRow
            label={gt("Show usage consumed")}
            subtitle={gt(
              "Fill usage limit bars from 0% to 100% used instead of draining the remaining allowance.",
            )}
            disabled={showUsed === null}
            value={showUsed === true}
            onValueChange={(value) => void savePreferences({ usageLimitsShowUsed: value })}
          />
        </SettingsSection>
      </ScrollView>
    </SettingsScreen>
  );
}

const controls = requireOptionalNativeModule<{
  setScoutIcon?: (name: string) => Promise<boolean>;
}>("TempoNativeControls");

// iOS announces each change. Combine consecutive color and expression taps into one request.
let pendingIcon: ReturnType<typeof setTimeout> | undefined;

function scheduleScoutIcon(name: string, setFailed: (failed: boolean) => void) {
  clearTimeout(pendingIcon);
  pendingIcon = setTimeout(() => {
    void controls?.setScoutIcon?.(name).then(
      (changed) => setFailed(!changed),
      () => setFailed(true),
    );
  }, 450);
}

function ScoutSettings() {
  const gt = useGT();
  const m = useMessages();
  const automatic = useAtomValue(scoutAutoAtom);
  const palette = useAtomValue(scoutColorAtom);
  const expression = useAtomValue(scoutExpressionAtom);
  const save = useAtomCommand(saveMobilePreferences);
  const [failed, setFailed] = useState(false);
  const choose = async (patch: { scoutColor?: ScoutColor; scoutExpression?: ScoutExpression }) => {
    const result = await save(patch);
    if (result._tag !== "Success" || !controls?.setScoutIcon) return;
    const { scoutColor = "mint", scoutExpression = "classic" } = result.value;
    const name = `scout_${scoutColor}_${scoutExpression}`;
    scheduleScoutIcon(name, setFailed);
  };
  return (
    <SettingsSection
      title={gt("Scout")}
      footer={
        failed
          ? gt("The home screen icon could not be updated. Tap your selection to retry.")
          : controls?.setScoutIcon
            ? gt("Customize the app icon on this device.")
            : gt("Customize the in-app icon on this device.")
      }
    >
      <View className="items-center gap-1 py-3">
        <TempoWordmark height={64} />
        <View className="flex-row flex-wrap justify-center">
          {ScoutColor.literals.map((color) => (
            <Pressable
              key={color}
              accessibilityRole="button"
              accessibilityLabel={m(scoutColors[color].label)}
              accessibilityState={{ selected: color === palette }}
              className="size-11 items-center justify-center"
              onPress={() => void choose({ scoutColor: color })}
            >
              <View
                className={
                  color === palette ? "rounded-full border-2 border-foreground p-0.5" : "p-1"
                }
              >
                <View
                  className="size-7 rounded-full"
                  style={{ backgroundColor: scoutColors[color].background }}
                />
              </View>
            </Pressable>
          ))}
        </View>
        <View className="flex-row flex-wrap justify-center">
          {ScoutExpression.literals.map((face) => (
            <Pressable
              key={face}
              accessibilityRole="button"
              accessibilityLabel={m(scoutExpressions[face].label)}
              accessibilityState={{ selected: expression === face }}
              className="size-11 items-center justify-center"
              onPress={() => void choose({ scoutExpression: face })}
            >
              <View
                className={
                  expression === face ? "rounded-xl border-2 border-foreground p-0.5" : "p-1"
                }
              >
                <ScoutIcon height={30} palette={palette} expression={face} />
              </View>
            </Pressable>
          ))}
        </View>
      </View>
      <SettingsSwitchRow
        label={gt("React to agent activity")}
        subtitle={gt("Scout reacts inside the app. Your home screen keeps your chosen expression.")}
        value={automatic}
        onValueChange={(scoutAuto) => void save({ scoutAuto })}
      />
    </SettingsSection>
  );
}
