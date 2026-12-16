import {
  ChatPetAccessory,
  ChatPetKind,
  ChatPetSize,
  DEFAULT_CHAT_PET,
  ScoutColor,
} from "@drgloo/contracts/settings";
import { chatPetAccessories, chatPetKinds } from "@drgloo/shared/chatPet";
import { scoutColors } from "@drgloo/shared/scout";
import { useGT, useMessages } from "gt-react";

import { setChatPetHidden, updateChatPet, useChatPetHidden } from "../../chatPetStore";
import { useClientSettings } from "../../hooks/useSettings";
import { ensureLocalApi } from "../../localApi";
import { ChatPetArt } from "../chat/ChatPetArt";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function ChatPetSettings() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const pet = useClientSettings((settings) => settings.chatPet);
  const hidden = useChatPetHidden();
  const { unlocked: _unlocked, ...defaults } = DEFAULT_CHAT_PET;
  const changed = Object.entries(defaults).some(
    ([key, value]) => pet[key as keyof typeof defaults] !== value,
  );

  const clearRewards = async () => {
    const confirmed = await ensureLocalApi().dialogs.confirm(
      gt("Clear all chat pet rewards? You can earn them again."),
    );
    if (confirmed) await updateChatPet({ unlocked: [], accessory: null });
  };

  return (
    <SettingsSection id="appearance-chat-pet" title={gt("Chat pet")}>
      <SettingsRow
        {...searchableSetting("chat-pet")}
        description={gt("A companion above the message box, saved on this device.")}
        resetAction={
          changed ? (
            <SettingResetButton
              ariaLabel={gt("Reset chat pet")}
              onClick={() => {
                setChatPetHidden(false);
                void updateChatPet(defaults);
              }}
            />
          ) : null
        }
        control={
          <div className="flex items-center gap-3">
            <ChatPetArt
              className="size-12 text-foreground"
              aria-hidden
              kind={pet.kind}
              color={pet.color}
              pose="rest"
              accessory={pet.accessory}
            />
            {pet.enabled && hidden ? (
              <Button size="sm" variant="outline" onClick={() => setChatPetHidden(false)}>
                {gt("Recall")}
              </Button>
            ) : null}
            <Switch
              checked={pet.enabled}
              aria-label={gt("Chat pet")}
              onCheckedChange={(enabled) => {
                setChatPetHidden(false);
                void updateChatPet({ enabled });
              }}
            />
          </div>
        }
      />
      {pet.enabled ? (
        <>
          <SettingsRow
            title={gt("Pet")}
            control={
              <ToggleGroup
                aria-label={gt("Pet")}
                value={[pet.kind]}
                onValueChange={([kind]) => {
                  if (kind) void updateChatPet({ kind: kind as ChatPetKind });
                }}
              >
                {ChatPetKind.literals.map((kind) => (
                  <Toggle key={kind} value={kind}>
                    {m(chatPetKinds[kind].label)}
                  </Toggle>
                ))}
              </ToggleGroup>
            }
          />
          <SettingsRow
            title={gt("Color")}
            control={
              <ToggleGroup
                aria-label={gt("Color")}
                value={[pet.color]}
                onValueChange={([color]) => {
                  if (color) void updateChatPet({ color: color as ScoutColor });
                }}
              >
                {ScoutColor.literals.map((color) => (
                  <Toggle key={color} value={color}>
                    {m(scoutColors[color].label)}
                  </Toggle>
                ))}
              </ToggleGroup>
            }
          />
          <SettingsRow
            title={gt("Size")}
            control={
              <ToggleGroup
                aria-label={gt("Size")}
                value={[String(pet.size)]}
                onValueChange={([size]) => {
                  if (size) void updateChatPet({ size: Number(size) as ChatPetSize });
                }}
              >
                {ChatPetSize.literals.map((size) => (
                  <Toggle key={size} value={String(size)}>
                    {`${size}%`}
                  </Toggle>
                ))}
              </ToggleGroup>
            }
          />
          <SettingsRow
            title={gt("React to this chat")}
            description={gt("Follow typing, work, requests and results.")}
            control={
              <Switch
                checked={pet.reactions}
                aria-label={gt("React to this chat")}
                onCheckedChange={(reactions) => void updateChatPet({ reactions })}
              />
            }
          />
          <SettingsRow
            title={gt("Keep the pet still")}
            description={gt("Your device's reduced motion setting also applies.")}
            control={
              <Switch
                checked={pet.reducedMotion}
                aria-label={gt("Keep the pet still")}
                onCheckedChange={(reducedMotion) => void updateChatPet({ reducedMotion })}
              />
            }
          />
          <SettingsRow
            title={gt("Position")}
            control={
              <Button
                size="sm"
                variant="outline"
                onClick={() => void updateChatPet({ position: 1 })}
              >
                {gt("Reset position")}
              </Button>
            }
          />
        </>
      ) : null}
      {ChatPetAccessory.literals.map((accessory) => {
        const earned = pet.unlocked.includes(accessory);
        const worn = pet.accessory === accessory;
        return (
          <SettingsRow
            key={accessory}
            title={m(chatPetAccessories[accessory].label)}
            description={m(chatPetAccessories[accessory].unlock)}
            control={
              <Button
                size="sm"
                variant="outline"
                disabled={!earned}
                onClick={() => void updateChatPet({ accessory: worn ? null : accessory })}
              >
                {!earned ? gt("Locked") : worn ? gt("Remove") : gt("Wear")}
              </Button>
            }
          />
        );
      })}
      {pet.unlocked.length > 0 ? (
        <SettingsRow
          title={gt("Rewards")}
          control={
            <Button size="sm" variant="outline" onClick={() => void clearRewards()}>
              {gt("Clear rewards")}
            </Button>
          }
        />
      ) : null}
    </SettingsSection>
  );
}
