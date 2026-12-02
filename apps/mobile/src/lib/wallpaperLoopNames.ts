import { msg } from "gt-react-native";

import { m, type MessageResolver } from "../i18n/messages";

const THEME_BACKGROUND_LOOP_NAMES = {
  aurora: msg("Aurora"),
  mist: msg("Mist"),
  pulse: msg("Pulse"),
  dune: msg("Dune"),
} as const;

export function themeBackgroundLoopName(id: string, resolve: MessageResolver = m): string {
  if (Object.hasOwn(THEME_BACKGROUND_LOOP_NAMES, id)) {
    return resolve(THEME_BACKGROUND_LOOP_NAMES[id as keyof typeof THEME_BACKGROUND_LOOP_NAMES]);
  }
  return id;
}
