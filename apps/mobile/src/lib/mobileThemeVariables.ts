import { BUILT_IN_THEME_IDS, type ThemeDefinition } from "@drgloo/shared/themePalettes";
import defaultThemeVariables from "../../generated-uniwind-default-theme-variables.json";
import {
  iconTileColor,
  DEFAULT_MOBILE_THEME_ID,
  flattenThemeColor,
  findCustomMobileTheme,
  getMobileThemeVariables,
  themeColorWithAlpha,
  themeColorWithContrast,
  type MobileThemeAppearance,
  type MobileThemeId,
  type MobileThemeVariables,
} from "./mobileTheme";

const defaults = defaultThemeVariables as Readonly<
  Record<MobileThemeAppearance, MobileThemeVariables>
>;

const CARD_TEXT_ROLES = [
  "--color-foreground-secondary",
  "--color-foreground-muted",
  "--color-placeholder",
  "--color-primary-text",
] as const;

// A selected row in a sidebar sits on the drawer, so it must stay visible there with its labels.
function withVisibleSelection(variables: MobileThemeVariables): MobileThemeVariables {
  const selected = themeColorWithContrast(
    flattenThemeColor(variables["--color-thread-selected"], variables["--color-drawer"]),
    flattenThemeColor(variables["--color-drawer"], variables["--color-screen"]),
    1.2,
  );
  return {
    ...variables,
    "--color-thread-selected": selected,
    "--color-thread-selected-foreground": themeColorWithContrast(
      variables["--color-thread-selected-foreground"],
      selected,
    ),
    "--color-thread-selected-foreground-muted": themeColorWithContrast(
      variables["--color-thread-selected-foreground-muted"],
      selected,
    ),
  };
}

const baseVariablesCache = new Map<string, MobileThemeVariables>();
const runtimeVariablesCache = new Map<string, MobileThemeVariables>();
const runtimeOverridesCache = new Map<string, Readonly<Record<string, string>>>();

export function isCustomThemeId(themeId: MobileThemeId): boolean {
  return (
    themeId !== DEFAULT_MOBILE_THEME_ID &&
    themeId !== "material-you" &&
    !(BUILT_IN_THEME_IDS as readonly string[]).includes(themeId)
  );
}

const customVariablesCache = new WeakMap<ThemeDefinition, Map<string, MobileThemeVariables>>();

/** The variables of the generated stylesheet this theme is drawn on. */
export function getMobileThemeBaseVariables(
  themeId: MobileThemeId,
  appearance: MobileThemeAppearance,
): MobileThemeVariables {
  if (
    themeId === DEFAULT_MOBILE_THEME_ID ||
    themeId === "material-you" ||
    isCustomThemeId(themeId)
  ) {
    return defaults[appearance];
  }
  const key = `${themeId}:${appearance}`;
  const cached = baseVariablesCache.get(key);
  if (cached !== undefined) return cached;
  const computed = getMobileThemeVariables(themeId, appearance);
  baseVariablesCache.set(key, computed);
  return computed;
}

export function getMobileThemeRuntimeVariables(
  themeId: MobileThemeId,
  appearance: MobileThemeAppearance,
  platform: string,
  customThemes?: ReadonlyArray<ThemeDefinition>,
): MobileThemeVariables {
  const key = `${themeId}:${appearance}:${platform}`;
  let cache = runtimeVariablesCache;
  const custom =
    customThemes === undefined ? undefined : findCustomMobileTheme(themeId, customThemes);
  if (custom !== undefined) {
    cache = customVariablesCache.get(custom) ?? new Map();
    customVariablesCache.set(custom, cache);
  }
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const computed = withVisibleSelection(
    platformThemeVariables(themeId, appearance, platform, customThemes),
  );
  cache.set(key, computed);
  return computed;
}

export function diffMobileThemeVariables(
  base: MobileThemeVariables,
  target: MobileThemeVariables,
): Readonly<Record<string, string>> {
  const diff: Record<string, string> = {};
  for (const [name, value] of Object.entries(target)) {
    if (base[name as keyof MobileThemeVariables] !== value) {
      diff[name] = value;
    }
  }
  return diff;
}

export function getMobileThemeRuntimeVariableOverrides(
  themeId: MobileThemeId,
  appearance: MobileThemeAppearance,
  platform: string,
): Readonly<Record<string, string>> {
  const key = `${themeId}:${appearance}:${platform}`;
  const cached = runtimeOverridesCache.get(key);
  if (cached !== undefined) return cached;
  const diff = diffMobileThemeVariables(
    getMobileThemeBaseVariables(themeId, appearance),
    getMobileThemeRuntimeVariables(themeId, appearance, platform),
  );
  runtimeOverridesCache.set(key, diff);
  return diff;
}

function platformThemeVariables(
  themeId: MobileThemeId,
  appearance: MobileThemeAppearance,
  platform: string,
  customThemes: ReadonlyArray<ThemeDefinition> | undefined,
): MobileThemeVariables {
  const usesDefaultPalette = themeId === DEFAULT_MOBILE_THEME_ID || themeId === "material-you";
  const variables =
    themeId !== "material-you" && isCustomThemeId(themeId)
      ? getMobileThemeVariables(themeId, appearance, customThemes)
      : getMobileThemeBaseVariables(themeId, appearance);
  const frame = themeColorWithAlpha(
    variables[usesDefaultPalette ? "--color-row-hover" : "--color-drawer"],
    1,
  );
  if (platform === "ios" && usesDefaultPalette && appearance === "light") {
    return {
      ...variables,
      "--color-header": frame,
      "--color-header-foreground": variables["--color-drawer-foreground"],
      "--color-drawer": frame,
      "--color-drawer-foreground-muted": variables["--color-foreground-muted"],
    };
  }
  if (platform !== "android") return variables;

  // Android paints the drawer as the page inside a lighter frame, so dark cards lift off both.
  const screen = variables["--color-screen"];
  const groupedCard =
    appearance === "dark"
      ? themeColorWithContrast(
          variables["--color-grouped-card"],
          [screen, flattenThemeColor(frame, screen)],
          1.2,
        )
      : variables["--color-grouped-card"];
  const readableOnCard = (role: (typeof CARD_TEXT_ROLES)[number]) =>
    [role, themeColorWithContrast(variables[role], groupedCard)] as const;
  return {
    ...variables,
    ...Object.fromEntries(CARD_TEXT_ROLES.map(readableOnCard)),
    "--color-header": frame,
    "--color-header-foreground": variables["--color-drawer-foreground"],
    "--color-drawer": screen,
    "--color-grouped-card": groupedCard,
    "--color-icon-tile": iconTileColor(groupedCard, variables["--color-subtle-strong"]),
  };
}
