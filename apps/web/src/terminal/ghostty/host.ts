import { subscribeI18n } from "~/i18n/runtime";
import type { GhosttyHost } from "@drgloo/terminal-ghostty/host";
import { m, type MessageResolver } from "~/i18n/messages";
import { msg } from "gt-react";

import { isMonospaceFamily } from "../../appearanceFonts";
import { SELECTION_MULTI_CLICK_INTERVAL_MS } from "../../lib/selectionActions";
import { observeResize } from "../../lib/observeResize";
import { isPressMove } from "../../lib/pressPointer";

type TerminalLabels = ReturnType<GhosttyHost["labels"]>;

const terminalLabels = (resolve: MessageResolver): TerminalLabels => ({
  input: resolve(msg("Terminal input")),
  scrollback: resolve(msg("Terminal scrollback")),
});

/** The web app's translations, resize batching and font probe, for every surface it creates. */
export const webGhosttyHost: GhosttyHost = {
  observeResize: (element, callback) => observeResize(element, () => callback()),
  isMonospaceFamily,
  labels: () => terminalLabels(m),
  subscribeLabels: subscribeI18n,
  selectionMultiClickIntervalMs: SELECTION_MULTI_CLICK_INTERVAL_MS,
  primaryPasteEnabled: () => window.desktopBridge?.getPrimaryPasteEnabled?.() !== false,
  isPressMove,
};
