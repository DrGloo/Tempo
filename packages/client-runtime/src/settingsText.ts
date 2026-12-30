import type { MFunctionType } from "gt-i18n/types";
import type { ServerSettings } from "@drgloo/contracts/settings";
import { mFallback, msg } from "gt-i18n";
type Msg = string;

/** Text settings mobile edits on a form of their own, saved to every selected environment. */
export type TextSettingKey = "threadTitleInstructions" | "addProjectBaseDirectory";

export const TEXT_SETTINGS: Readonly<
  Record<
    TextSettingKey,
    {
      readonly title: string | Msg;
      readonly placeholder: string | Msg;
      readonly footer: string | Msg;
      /** Prose; the others are paths, left as typed. */
      readonly multiline: boolean;
    }
  >
> = {
  threadTitleInstructions: {
    title: msg("Title instructions"),
    placeholder: msg("Keep titles to a few words. Lead with the main subject."),
    footer: msg("Appended to the prompt for new and regenerated thread titles."),
    multiline: true,
  },
  addProjectBaseDirectory: {
    title: msg("Base folder"),
    placeholder: "~/",
    footer: msg("Add project starts in this folder. Leave empty to use {path}.", { path: "~/" }),
    multiline: false,
  },
};

type TextSettingTarget = { readonly settings: Pick<ServerSettings, TextSettingKey> };

/** The value every target has, or null when they differ. */
export function savedTextSetting(
  targets: ReadonlyArray<TextSettingTarget>,
  key: TextSettingKey,
): string | null {
  const first = targets[0]?.settings[key] ?? "";
  return targets.every(({ settings }) => settings[key] === first) ? first : null;
}

/** What the setting's row shows: the path itself, or whether there is text. */
export function textSettingValue(
  targets: ReadonlyArray<TextSettingTarget>,
  key: TextSettingKey,
  resolve: MFunctionType = mFallback,
): string {
  const saved = savedTextSetting(targets, key);
  if (saved === null) return resolve(msg("Mixed", { $context: "values differ across targets" }));
  if (!TEXT_SETTINGS[key].multiline) return saved || resolve(TEXT_SETTINGS[key].placeholder);
  return saved === ""
    ? resolve(msg("None", { $context: "no instructions are set" }))
    : resolve(msg("Custom", { $context: "instructions are set" }));
}
