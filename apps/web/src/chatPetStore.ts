// Window-local pet state: nothing here is persisted.
import type { ChatPetPreferences } from "@drgloo/contracts/settings";
import { useSyncExternalStore } from "react";

import {
  ensureClientSettingsHydrated,
  getClientSettings,
  updateClientSettings,
} from "./hooks/useSettings";

const hiddenListeners = new Set<() => void>();
let hidden = false;

export function setChatPetHidden(next: boolean) {
  if (next === hidden) return;
  hidden = next;
  for (const listener of hiddenListeners) listener();
}

const subscribeHidden = (listener: () => void) => {
  hiddenListeners.add(listener);
  return () => void hiddenListeners.delete(listener);
};

export function useChatPetHidden() {
  return useSyncExternalStore(subscribeHidden, () => hidden);
}

export async function updateChatPet(patch: Partial<ChatPetPreferences>) {
  // The write replaces the whole object, so it must merge onto the stored one, not the defaults.
  await ensureClientSettingsHydrated();
  return updateClientSettings({ chatPet: { ...getClientSettings().chatPet, ...patch } });
}

/** Shows, hides or first enables the pet. */
export async function toggleChatPet() {
  await ensureClientSettingsHydrated();
  if (!getClientSettings().chatPet.enabled) {
    setChatPetHidden(false);
    void updateChatPet({ enabled: true });
  } else setChatPetHidden(!hidden);
}

const editListeners = new Set<(draftKey: string) => void>();

/** Says that the user edited a draft. Carries no draft content. */
export function notifyChatPetEdit(draftKey: string) {
  for (const listener of editListeners) listener(draftKey);
}

export function subscribeChatPetEdits(listener: (draftKey: string) => void) {
  editListeners.add(listener);
  return () => void editListeners.delete(listener);
}
