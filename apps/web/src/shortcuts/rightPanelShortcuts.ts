import type { KeybindingCommand } from "@drgloo/contracts";

import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "../components/chat/composerFocusRedirect";
import { isContextMenuOpen } from "../contextMenuFallback";

// The narrow right panel renders as a sheet-popup, so it must not block closing itself.
export const OPEN_LAYER_SELECTOR = `:is(${TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR}):not([data-slot="sheet-popup"])`;

export function isRightPanelShortcutBlockedByContextMenu(command: KeybindingCommand | null) {
  return (command === "rightPanel.close" || command === "rightPanel.toggle") && isContextMenuOpen();
}

/** A menu or popup that is open owns the keyboard, so these shortcuts wait until it closes. */
export function isRightPanelShortcutBlockedByOpenLayer(command: KeybindingCommand | null) {
  return (
    (command === "rightPanel.close" || command === "rightPanel.toggle") &&
    (isContextMenuOpen() || document.querySelector(OPEN_LAYER_SELECTOR) !== null)
  );
}
