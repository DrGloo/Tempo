import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  ChatPetAccessory,
  ChatPetKind,
  ChatPetSize,
  DEFAULT_CHAT_PET,
  ScoutColor,
  type ChatPetPreferences,
} from "@drgloo/contracts/settings";
import { chatPetAccessories, chatPetKinds } from "@drgloo/shared/chatPet";
import { scoutColors } from "@drgloo/shared/scout";
import { useGT, useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../../../components/ui/AppText";
import { Button } from "../../../../components/ui/Button";
import * as Dialog from "../../../../components/ui/Dialog";
import { cn } from "../../../../lib/cn";
import { chatPetAtom, chatPetHiddenAtom, chatPetUpdate } from "../../../../state/chat-pet";
import { saveMobilePreferences } from "../../../../state/preferences";
import { useAtomCommand } from "../../../../state/use-atom-command";
import { ChatPetArt } from "../../../chat-pet/ChatPetArt";
import { SettingsSection } from "../../components/SettingsSection";
import { SettingsSwitchRow } from "../../components/SettingsSwitchRow";

function Choices<Value extends string | number>(props: {
  readonly title: string;
  readonly values: ReadonlyArray<Value>;
  readonly selected: Value;
  readonly label: (value: Value) => string;
  readonly onSelect: (value: Value) => void;
}) {
  return (
    <View className="gap-1 px-4 py-2">
      <Text className="text-sm text-foreground-muted">{props.title}</Text>
      <View className="flex-row flex-wrap gap-2">
        {props.values.map((value) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityLabel={`${props.title}: ${props.label(value)}`}
            accessibilityState={{ selected: value === props.selected }}
            className={cn(
              "min-h-11 justify-center rounded-full border px-4",
              value === props.selected ? "border-foreground" : "border-transparent bg-subtle",
            )}
            onPress={() => props.onSelect(value)}
          >
            <Text className="text-sm text-foreground">{props.label(value)}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export function ChatPetAppearanceSection() {
  const gt = useGT();
  const m = useMessages();
  const pet = useAtomValue(chatPetAtom);
  const [hidden, setHidden] = useAtom(chatPetHiddenAtom);
  const save = useAtomCommand(saveMobilePreferences);
  const update = (patch: Partial<ChatPetPreferences>) => void save(chatPetUpdate(patch));
  const { unlocked: _defaultUnlocked, ...defaults } = DEFAULT_CHAT_PET;
  const changed = Object.entries(defaults).some(
    ([key, value]) => pet[key as keyof typeof defaults] !== value,
  );

  return (
    <SettingsSection
      title={gt("Chat pet")}
      footer={gt("A companion above the message box, saved on this device.")}
    >
      <View className="items-center py-3" accessibilityElementsHidden>
        <ChatPetArt
          size={Math.round((64 * pet.size) / 100)}
          kind={pet.kind}
          color={pet.color}
          pose="rest"
          accessory={pet.accessory}
        />
      </View>
      <SettingsSwitchRow
        label={gt("Chat pet")}
        value={pet.enabled}
        onValueChange={(enabled) => {
          setHidden(false);
          update({ enabled });
        }}
      />
      {pet.enabled && hidden ? (
        <View className="items-center py-2">
          <Button label={gt("Recall")} onPress={() => setHidden(false)} />
        </View>
      ) : null}
      {pet.enabled ? (
        <>
          <Choices
            title={gt("Pet")}
            values={ChatPetKind.literals}
            selected={pet.kind}
            label={(kind) => m(chatPetKinds[kind].label)}
            onSelect={(kind) => update({ kind })}
          />
          <Choices
            title={gt("Color")}
            values={ScoutColor.literals}
            selected={pet.color}
            label={(color) => m(scoutColors[color].label)}
            onSelect={(color) => update({ color })}
          />
          <Choices
            title={gt("Size")}
            values={ChatPetSize.literals}
            selected={pet.size}
            label={(size) => `${size}%`}
            onSelect={(size) => update({ size })}
          />
          <SettingsSwitchRow
            label={gt("React to this chat")}
            subtitle={gt("Follow typing, work, requests and results.")}
            value={pet.reactions}
            onValueChange={(reactions) => update({ reactions })}
          />
          <SettingsSwitchRow
            label={gt("Keep the pet still")}
            subtitle={gt("Your device's reduced motion setting also applies.")}
            value={pet.reducedMotion}
            onValueChange={(reducedMotion) => update({ reducedMotion })}
          />
          <View className="items-center py-2">
            <Button label={gt("Reset position")} onPress={() => update({ position: 1 })} />
          </View>
        </>
      ) : null}
      {ChatPetAccessory.literals.map((accessory) => {
        const earned = pet.unlocked.includes(accessory);
        const worn = pet.accessory === accessory;
        const name = m(chatPetAccessories[accessory].label);
        const action = !earned ? gt("Locked") : worn ? gt("Remove") : gt("Wear");
        return (
          <View key={accessory} className="flex-row items-center gap-3 px-4 py-2">
            <View className="min-w-0 flex-1">
              <Text className="text-foreground">{name}</Text>
              <Text className="text-xs text-foreground-muted">
                {m(chatPetAccessories[accessory].unlock)}
              </Text>
            </View>
            <Button
              size="compact"
              label={action}
              accessibilityLabel={`${name}: ${action}`}
              disabled={!earned}
              onPress={() => update({ accessory: worn ? null : accessory })}
            />
          </View>
        );
      })}
      {changed || pet.unlocked.length > 0 ? (
        <View className="flex-row flex-wrap justify-center gap-2 py-2">
          {changed ? (
            <Button
              label={gt("Reset chat pet")}
              onPress={() => {
                setHidden(false);
                update(defaults);
              }}
            />
          ) : null}
          {pet.unlocked.length > 0 ? (
            <Button
              tone="danger"
              label={gt("Clear rewards")}
              onPress={() =>
                Dialog.confirm({
                  title: gt("Clear all chat pet rewards? You can earn them again."),
                  confirmText: gt("Clear rewards"),
                  destructive: true,
                  onConfirm: () => update({ unlocked: [], accessory: null }),
                })
              }
            />
          ) : null}
        </View>
      ) : null}
    </SettingsSection>
  );
}
