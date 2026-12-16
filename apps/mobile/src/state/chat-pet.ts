import { DEFAULT_CHAT_PET, type ChatPetPreferences } from "@drgloo/contracts/settings";
import { AsyncResult, Atom } from "effect/reactivity";

import type { Preferences } from "../persistence/mobile-preferences";
import { mobilePreferencesAtom } from "./preferences";

export const chatPetAtom = Atom.make((get): ChatPetPreferences => {
  const preferences = get(mobilePreferencesAtom);
  return AsyncResult.isSuccess(preferences)
    ? (preferences.value.chatPet ?? DEFAULT_CHAT_PET)
    : DEFAULT_CHAT_PET;
});

/** "Hide for now": lasts until recalled or the app restarts, never persisted. */
export const chatPetHiddenAtom = Atom.make(false).pipe(Atom.keepAlive);

/** A preference update that merges into whatever pet choices are stored at write time. */
export function chatPetUpdate(
  change: Partial<ChatPetPreferences> | ((pet: ChatPetPreferences) => ChatPetPreferences),
) {
  return {
    transform: (current: Preferences): Partial<Preferences> => {
      const pet = current.chatPet ?? DEFAULT_CHAT_PET;
      return { chatPet: typeof change === "function" ? change(pet) : { ...pet, ...change } };
    },
  };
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
