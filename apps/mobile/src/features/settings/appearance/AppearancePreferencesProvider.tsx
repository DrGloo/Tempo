import {
  createContext,
  startTransition,
  use,
  useCallback,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { AppState, Appearance, Platform, useColorScheme } from "react-native";

import { manufacturer } from "expo-device";
import {
  resolveAndroidNavigationStyle,
  type AndroidNavigationStyle,
} from "../../../lib/androidNavigationStyle";

import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@drgloo/client-runtime/state/runtime";
import { withMobileTheme } from "@drgloo/client-runtime/theme-editor";
import type { ThemeDefinition } from "@drgloo/shared/themePalettes";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { RegistryContext } from "@effect/atom-react";
import { runAtomCommand } from "@drgloo/client-runtime/state/runtime";

import { Uniwind } from "uniwind";

import {
  resolveAppearance,
  resolveAppearancePreferences,
  type ResolvedAppearance,
} from "../../../lib/appearancePreferences";
import {
  MOBILE_FONT_FAMILIES,
  MOBILE_MONO_FONT_FAMILIES,
  resolveMobileFontId,
  resolveMobileMonoFontId,
  type MobileFontFamilies,
  type MobileFontId,
  type MobileMonoFontId,
} from "../../../lib/fontFamilies";
import {
  resolveWallpaperPreferences,
  type WallpaperPreferences,
  type WallpaperSource,
} from "../../../lib/wallpaperPreferences";
import { deleteWallpaperSourceFile, persistWallpaperFile } from "../../../lib/wallpaperStorage";
import { appAtomRegistry } from "../../../state/atom-registry";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import {
  readInitialPreferencesSync,
  type Preferences,
} from "../../../persistence/mobile-preferences";
import {
  isSystemColorsAvailable,
  readSystemColorPalettes,
  type MaterialYouPalettes,
} from "../../../lib/materialYouPalette";
import { materialYouPaletteToMobileThemeVariables } from "../../../lib/materialYouTheme";
import { getMobileThemeRuntimeVariables, isCustomThemeId } from "../../../lib/mobileThemeVariables";
import type { MobileThemeVariables } from "../../../lib/mobileTheme";
import {
  createMobileThemePairPatch,
  createMobileThemeSelectionPatch,
  customThemesPatch,
  normalizeMobileThemeMode,
  resolveMobileThemeIds,
  type MobileThemeAppearance,
  type MobileThemeId,
  type MobileThemeIds,
  type MobileThemeMode,
} from "../../../lib/mobileTheme";
import {
  createMobileThemeRuntimeOperations,
  getMobileUniwindThemeSelection,
  resolveActiveThemeVariableOverrides,
  type MobileThemeRuntimeState,
  type MobileUniwindThemeName,
} from "../../../lib/mobileThemeRuntime";

interface AppearancePreferencesState {
  readonly appearance: ResolvedAppearance;
  readonly themeId: MobileThemeId;
  readonly themeIds: MobileThemeIds;
  readonly customThemes: ReadonlyArray<ThemeDefinition>;
  /** Adds or replaces a theme, and with `select` uses it where it has a palette. */
  /** Rejects when the theme could not be stored; the list is then as it was. */
  readonly saveCustomTheme: (
    theme: ThemeDefinition,
    options: { readonly select: boolean },
  ) => Promise<void>;
  readonly removeCustomTheme: (theme: ThemeDefinition) => void;
  readonly themeMode: MobileThemeMode;
  readonly androidNavigationStyle: AndroidNavigationStyle;
  readonly setAndroidNavigationStyle: (value: AndroidNavigationStyle) => void;
  readonly themeAppearance: MobileThemeAppearance;
  readonly systemColorsAvailable: boolean;
  readonly systemColorsActive: boolean;
  readonly themeVariables: MobileThemeVariables;
  readonly themeVariablesByAppearance: Readonly<
    Record<MobileThemeAppearance, MobileThemeVariables>
  >;
  readonly systemColorPalettes: ReturnType<typeof readSystemColorPalettes>;
  readonly setThemeIdForAppearance: (
    appearance: MobileThemeAppearance,
    value: MobileThemeId,
  ) => void;
  readonly setThemeIdForBothAppearances: (value: MobileThemeId) => void;
  readonly setThemeMode: (value: MobileThemeMode) => void;
  readonly setBaseFontSize: (value: number) => void;
  readonly fontId: MobileFontId;
  readonly fontFamilies: MobileFontFamilies;
  readonly setFontId: (value: MobileFontId) => void;
  readonly monoFontId: MobileMonoFontId;
  readonly monoFontFamily: string;
  readonly setMonoFontId: (value: MobileMonoFontId) => void;
  readonly setTerminalFontSize: (value: number | null) => void;
  readonly setCodeFontSize: (value: number | null) => void;
  readonly setCodeWordBreak: (value: boolean) => void;
  readonly mathRenderingEnabled: boolean;
  readonly setMathRenderingEnabled: (value: boolean) => void;
  readonly wallpaper: WallpaperPreferences["wallpaper"];
  readonly wallpaperAnimate: boolean;
  readonly wallpaperDim: number;
  readonly setWallpaperFromPicker: (input: {
    readonly uri: string;
    readonly mimeType: string;
    readonly name?: string | null;
    readonly sizeBytes?: number | null;
  }) => Promise<void>;
  readonly setWallpaperFromGallery: (id: string) => Promise<void>;
  readonly removeWallpaper: () => Promise<void>;
  readonly setWallpaperAnimate: (value: boolean) => void;
  readonly setWallpaperDim: (value: number) => void;
}

interface AppearancePreferencesContextValue extends AppearancePreferencesState {
  readonly isReady: boolean;
}

const AppearancePreferencesContext = createContext<AppearancePreferencesState | null>(null);
const AppearancePreferencesReadyContext = createContext<boolean | null>(null);
const AppearancePreferencesWithReadyContext =
  createContext<AppearancePreferencesContextValue | null>(null);

function storedPreferencesOf<E>(
  result: AsyncResult.AsyncResult<Preferences, E>,
  fallback: Preferences | null = readInitialPreferencesSync(),
) {
  return AsyncResult.isSuccess(result) ? result.value : fallback;
}

const systemColorSchemeAtom = Atom.make((get): MobileThemeAppearance => {
  let current: MobileThemeAppearance = Appearance.getColorScheme() === "dark" ? "dark" : "light";
  const subscription = Appearance.addChangeListener(({ colorScheme }) => {
    const next: MobileThemeAppearance = colorScheme === "dark" ? "dark" : "light";
    if (next === current) return;
    current = next;
    get.setSelf(next);
  });
  get.addFinalizer(() => {
    subscription.remove();
  });
  return current;
}).pipe(Atom.withLabel("mobile:system-color-scheme"));

/**
 * Material You palettes follow the system wallpaper, which can change while the
 * app is in the background.
 */
const systemColorPalettesAtom = Atom.make((get): MaterialYouPalettes | null => {
  const initial = readSystemColorPalettes();
  if (!isSystemColorsAvailable) return initial;
  let current = initial;
  const refresh = () => {
    const next = readSystemColorPalettes();
    if (JSON.stringify(current) === JSON.stringify(next)) return;
    current = next;
    get.setSelf(next);
  };
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") refresh();
  });
  const focusSubscription = AppState.addEventListener("focus", refresh);
  get.addFinalizer(() => {
    subscription.remove();
    focusSubscription.remove();
  });
  return initial;
}).pipe(Atom.withLabel("mobile:system-color-palettes"));

const materialYouVariablesCache = new WeakMap<
  MaterialYouPalettes,
  Partial<Record<MobileThemeAppearance, MobileThemeVariables>>
>();

function resolveDynamicThemeVariables(
  themeId: MobileThemeId,
  appearance: MobileThemeAppearance,
  palettes: MaterialYouPalettes | null,
  customThemes?: ReadonlyArray<ThemeDefinition>,
): MobileThemeVariables | null {
  if (customThemes !== undefined && isCustomThemeId(themeId)) {
    return getMobileThemeRuntimeVariables(themeId, appearance, Platform.OS, customThemes);
  }
  if (themeId !== "material-you" || !isSystemColorsAvailable || !palettes) {
    return null;
  }
  let cached = materialYouVariablesCache.get(palettes);
  if (!cached) {
    cached = {};
    materialYouVariablesCache.set(palettes, cached);
  }
  const existing = cached[appearance];
  if (existing) return existing;
  const base = getMobileThemeRuntimeVariables(themeId, appearance, Platform.OS);
  const resolved = materialYouPaletteToMobileThemeVariables(palettes[appearance], appearance, base);
  cached[appearance] = resolved;
  return resolved;
}

const NO_CUSTOM_THEMES: ReadonlyArray<ThemeDefinition> = [];

// Every preference save reads the themes again. Keeping the same array when nothing in it changed
// keeps the palettes, and the whole app under them, from being rebuilt.
const customThemesAtom = Atom.make(
  (get) => storedPreferencesOf(get(mobilePreferencesAtom))?.customThemes ?? NO_CUSTOM_THEMES,
).pipe(
  Atom.withEquality(
    (left: ReadonlyArray<ThemeDefinition>, right: ReadonlyArray<ThemeDefinition>) =>
      left === right ||
      (left.length === right.length && JSON.stringify(left) === JSON.stringify(right)),
  ),
);

function resolveThemeVariablesByAppearance(
  themeIds: MobileThemeIds,
  palettes: MaterialYouPalettes | null,
  customThemes: ReadonlyArray<ThemeDefinition>,
): Readonly<Record<MobileThemeAppearance, MobileThemeVariables>> {
  const resolve = (appearance: MobileThemeAppearance) =>
    resolveDynamicThemeVariables(themeIds[appearance], appearance, palettes) ??
    getMobileThemeRuntimeVariables(themeIds[appearance], appearance, Platform.OS, customThemes);
  return { light: resolve("light"), dark: resolve("dark") };
}

/** The appearance whose theme is on screen, read from the native scheme. */
export function resolveThemeAppearance(stored: Preferences | null): MobileThemeAppearance {
  const themeMode = normalizeMobileThemeMode(stored?.themeMode);
  if (themeMode !== "system") return themeMode;
  return Appearance.getColorScheme() === "dark" ? "dark" : "light";
}

function runtimeStateFor(
  stored: Preferences | null,
  systemScheme: MobileThemeAppearance,
  palettes: MaterialYouPalettes | null,
  customThemes: ReadonlyArray<ThemeDefinition>,
): MobileThemeRuntimeState {
  const themeMode = normalizeMobileThemeMode(stored?.themeMode);
  const themeAppearance = themeMode === "system" ? systemScheme : themeMode;
  const themeIds = resolveMobileThemeIds(stored ?? {});
  const themeId = themeIds[themeAppearance];
  return {
    baseFontSize: resolveAppearancePreferences(stored).baseFontSize,
    fontId: resolveMobileFontId(stored?.fontId),
    monoFontId: resolveMobileMonoFontId(stored?.monoFontId),
    themeId,
    themeMode,
    themeAppearance,
    dynamicThemeVariables: resolveDynamicThemeVariables(
      themeId,
      themeAppearance,
      palettes,
      customThemes,
    ),
  };
}

const themeRuntimeStateAtom = Atom.make((get) =>
  runtimeStateFor(
    storedPreferencesOf(get(mobilePreferencesAtom)),
    get(systemColorSchemeAtom),
    get(systemColorPalettesAtom),
    get(customThemesAtom),
  ),
).pipe(
  Atom.withEquality(
    (left: MobileThemeRuntimeState, right: MobileThemeRuntimeState) =>
      left.baseFontSize === right.baseFontSize &&
      left.fontId === right.fontId &&
      left.monoFontId === right.monoFontId &&
      left.themeId === right.themeId &&
      left.themeMode === right.themeMode &&
      left.themeAppearance === right.themeAppearance &&
      left.dynamicThemeVariables === right.dynamicThemeVariables,
  ),
);

// Native appearance and Uniwind theme variables are process-global, so the
// last applied state is too. Setters apply ahead of the preference write so the
// first frame after a change already uses it; the atom subscription then sees
// no difference.
let appliedRuntimeState: MobileThemeRuntimeState | null = null;
const appliedVariablesByTheme = new Map<
  MobileUniwindThemeName,
  Readonly<Record<string, string | number>>
>();

function applyThemeRuntime(next: MobileThemeRuntimeState) {
  const isInitial = appliedRuntimeState === null;
  for (const operation of createMobileThemeRuntimeOperations(
    appliedRuntimeState,
    next,
    appliedVariablesByTheme,
  )) {
    if (operation.kind === "set-theme") {
      if (operation.theme === "system") {
        if (!Uniwind.hasAdaptiveThemes || Uniwind.currentTheme !== next.themeAppearance) {
          Uniwind.setTheme("system");
        }
      } else if (Uniwind.currentTheme !== operation.theme || Uniwind.hasAdaptiveThemes) {
        Uniwind.setTheme(operation.theme);
      }
      continue;
    }
    if (operation.kind === "update-variables") {
      Uniwind.updateCSSVariables(operation.themeName, operation.variables);
      appliedVariablesByTheme.set(operation.themeName, resolveActiveThemeVariableOverrides(next));
      continue;
    }
    if (operation.kind === "set-appearance-mode") {
      Appearance.setColorScheme(
        operation.themeMode === "system" ? "unspecified" : operation.appearance,
      );
    }
  }
  // Recover adaptive mode after Fast Refresh if a previous module forced a named theme.
  if (
    isInitial &&
    getMobileUniwindThemeSelection(next) === "system" &&
    (!Uniwind.hasAdaptiveThemes || Uniwind.currentTheme !== next.themeAppearance)
  ) {
    Uniwind.setTheme("system");
  }
  appliedRuntimeState = next;
}

function currentRuntimeState() {
  return appliedRuntimeState ?? appAtomRegistry.get(themeRuntimeStateAtom);
}

/**
 * App-lifetime: applies theme preferences to the native runtime and holds the
 * system scheme and palette listeners. Holding them here instead of `keepAlive`
 * lets the fast-refresh disposer release the replaced module's listeners.
 */
export function installAppearanceRuntime(): () => void {
  const releaseScheme = appAtomRegistry.mount(systemColorSchemeAtom);
  const releasePalettes = appAtomRegistry.mount(systemColorPalettesAtom);
  const unsubscribeRuntime = appAtomRegistry.subscribe(themeRuntimeStateAtom, applyThemeRuntime, {
    immediate: true,
  });
  return () => {
    unsubscribeRuntime();
    releasePalettes();
    releaseScheme();
  };
}

export function AppearancePreferencesProvider(props: { readonly children: ReactNode }) {
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const [bootPreferences] = useState(() => readInitialPreferencesSync());
  const registry = use(RegistryContext);
  const savePreferences = useCallback(
    (patch: Partial<Preferences>) =>
      runAtomCommand(registry, saveMobilePreferences, patch, {
        label: saveMobilePreferences.label,
        reportFailure: true,
        reportDefect: true,
      }),
    [registry],
  );
  const systemColorScheme = useColorScheme() === "dark" ? "dark" : "light";
  const hasLoadedPreferences = AsyncResult.isSuccess(preferencesResult);
  const storedPreferences = hasLoadedPreferences ? preferencesResult.value : bootPreferences;
  const preferences = useMemo(
    () => resolveAppearancePreferences(storedPreferences),
    [storedPreferences],
  );
  const androidNavigationStyle = resolveAndroidNavigationStyle(
    storedPreferences?.androidNavigationStyle,
    manufacturer,
    process.env.EXPO_PUBLIC_TEMPO_FLOATING_TABS === "1",
  );
  const themeMode = normalizeMobileThemeMode(storedPreferences?.themeMode);
  const themeAppearance = themeMode === "system" ? systemColorScheme : themeMode;
  const resolvedThemeIds = resolveMobileThemeIds(storedPreferences ?? {});
  const themeIds = useMemo<MobileThemeIds>(
    () => ({ light: resolvedThemeIds.light, dark: resolvedThemeIds.dark }),
    [resolvedThemeIds.dark, resolvedThemeIds.light],
  );
  const customThemes = useAtomValue(customThemesAtom);
  const themeId = themeIds[themeAppearance];
  const systemColorsActive = themeId === "material-you" && isSystemColorsAvailable;
  const systemColorPalettes = useAtomValue(systemColorPalettesAtom);
  const themeVariablesByAppearance = useMemo(
    () => resolveThemeVariablesByAppearance(themeIds, systemColorPalettes, customThemes),
    [themeIds, systemColorPalettes, customThemes],
  );
  const themeVariables = themeVariablesByAppearance[themeAppearance];
  const { baseFontSize, codeFontSize, codeWordBreak, terminalFontSize } = preferences;
  const appearance = useMemo(
    () => resolveAppearance({ baseFontSize, codeFontSize, codeWordBreak, terminalFontSize }),
    [baseFontSize, codeFontSize, codeWordBreak, terminalFontSize],
  );
  // When the boot snapshot hydrated appearance preferences synchronously on Frame 1, treat
  // appearance as ready immediately so resolving stored preferences does not flip context identity.
  const isReady = hasLoadedPreferences || bootPreferences !== null;
  const updatePreferences = useCallback(
    (patch: Partial<Preferences>) => {
      startTransition(() => {
        void savePreferences(patch);
      });
    },
    [savePreferences],
  );

  const updateThemePreferences = useCallback(
    (patch: Partial<Preferences>) => {
      void savePreferences(patch);
    },
    [savePreferences],
  );

  const setThemeIdForAppearance = useCallback(
    (targetAppearance: MobileThemeAppearance, value: MobileThemeId) => {
      // Read at call time: a second pick before the next render must build on
      // the first one's optimistic write.
      const selected = resolveMobileThemeIds(
        storedPreferencesOf(appAtomRegistry.get(mobilePreferencesAtom)) ?? {},
      );
      if (targetAppearance === themeAppearance) {
        const palettes = appAtomRegistry.get(systemColorPalettesAtom);
        applyThemeRuntime({
          ...currentRuntimeState(),
          themeId: value,
          themeAppearance,
          dynamicThemeVariables: resolveDynamicThemeVariables(
            value,
            themeAppearance,
            palettes,
            appAtomRegistry.get(customThemesAtom),
          ),
        });
      }
      updateThemePreferences(
        createMobileThemeSelectionPatch(selected, themeAppearance, targetAppearance, value),
      );
    },
    [themeAppearance, updateThemePreferences],
  );

  const setThemeIdForBothAppearances = useCallback(
    (value: MobileThemeId) => {
      const current = currentRuntimeState();
      const palettes = appAtomRegistry.get(systemColorPalettesAtom);
      applyThemeRuntime({
        ...current,
        themeId: value,
        dynamicThemeVariables: resolveDynamicThemeVariables(
          value,
          current.themeAppearance,
          palettes,
          appAtomRegistry.get(customThemesAtom),
        ),
      });
      updateThemePreferences(createMobileThemePairPatch(value));
    },
    [updateThemePreferences],
  );

  const updateCustomThemes = useCallback(
    (
      change: (themes: ReadonlyArray<ThemeDefinition>) => ReadonlyArray<ThemeDefinition>,
      selected?: ThemeDefinition,
    ) => {
      const current = storedPreferencesOf(appAtomRegistry.get(mobilePreferencesAtom)) ?? {};
      const patch = customThemesPatch(current, change(current.customThemes ?? []), selected);
      return savePreferences({
        ...patch,
        themeId: themeAppearance === "dark" ? patch.darkThemeId : patch.lightThemeId,
      });
    },
    [savePreferences, themeAppearance],
  );
  const saveCustomTheme = useCallback(
    async (theme: ThemeDefinition, options: { readonly select: boolean }) => {
      const result = await updateCustomThemes(
        (themes) => withMobileTheme(themes, theme),
        options.select ? theme : undefined,
      );
      if (result._tag === "Failure") throw squashAtomCommandFailure(result);
    },
    [updateCustomThemes],
  );
  const removeCustomTheme = useCallback(
    (theme: ThemeDefinition) =>
      void updateCustomThemes((themes) => themes.filter(({ id }) => id !== theme.id)),
    [updateCustomThemes],
  );

  const setThemeMode = useCallback(
    (value: MobileThemeMode) => {
      const current = currentRuntimeState();

      // Clear forced appearance before publishing System so useColorScheme batches the system palette into the preference commit.
      if (value === "system") {
        Appearance.setColorScheme("unspecified");
      }
      const nextAppearance: MobileThemeAppearance =
        value === "system" ? (Appearance.getColorScheme() === "dark" ? "dark" : "light") : value;
      const selected = resolveMobileThemeIds(
        storedPreferencesOf(appAtomRegistry.get(mobilePreferencesAtom)) ?? {},
      );
      const nextThemeId = selected[nextAppearance];
      const palettes = appAtomRegistry.get(systemColorPalettesAtom);
      applyThemeRuntime({
        ...current,
        themeId: nextThemeId,
        themeAppearance: nextAppearance,
        themeMode: value,
        dynamicThemeVariables: resolveDynamicThemeVariables(
          nextThemeId,
          nextAppearance,
          palettes,
          appAtomRegistry.get(customThemesAtom),
        ),
      });
      updateThemePreferences({ themeMode: value });
    },
    [updateThemePreferences],
  );

  const setAndroidNavigationStyle = useCallback(
    (value: AndroidNavigationStyle) => updatePreferences({ androidNavigationStyle: value }),
    [updatePreferences],
  );

  const setBaseFontSize = useCallback(
    (value: number) => {
      applyThemeRuntime({ ...currentRuntimeState(), baseFontSize: value });
      updatePreferences({ baseFontSize: value });
    },
    [updatePreferences],
  );

  const fontId = resolveMobileFontId(storedPreferences?.fontId);
  const setFontId = useCallback(
    (value: MobileFontId) => {
      applyThemeRuntime({ ...currentRuntimeState(), fontId: value });
      updatePreferences({ fontId: value });
    },
    [updatePreferences],
  );

  const monoFontId = resolveMobileMonoFontId(storedPreferences?.monoFontId);
  const setMonoFontId = useCallback(
    (value: MobileMonoFontId) => {
      applyThemeRuntime({ ...currentRuntimeState(), monoFontId: value });
      updatePreferences({ monoFontId: value });
    },
    [updatePreferences],
  );

  const setTerminalFontSize = useCallback(
    (value: number | null) => {
      updatePreferences({ terminalFontSize: value });
    },
    [updatePreferences],
  );

  const setCodeFontSize = useCallback(
    (value: number | null) => {
      updatePreferences({ codeFontSize: value });
    },
    [updatePreferences],
  );

  const setCodeWordBreak = useCallback(
    (value: boolean) => {
      updatePreferences({ codeWordBreak: value });
    },
    [updatePreferences],
  );

  const mathRenderingEnabled = storedPreferences?.mathRenderingEnabled === true;
  const setMathRenderingEnabled = useCallback(
    (value: boolean) => updatePreferences({ mathRenderingEnabled: value }),
    [updatePreferences],
  );

  const wallpaperPreferences = useMemo(
    () => resolveWallpaperPreferences(storedPreferences),
    [storedPreferences],
  );

  const currentWallpaper = (): WallpaperSource | null =>
    resolveWallpaperPreferences(storedPreferencesOf(appAtomRegistry.get(mobilePreferencesAtom)))
      .wallpaper;

  const setWallpaperFromPicker = async (input: {
    readonly uri: string;
    readonly mimeType: string;
    readonly name?: string | null;
    readonly sizeBytes?: number | null;
  }) => {
    const previous = currentWallpaper();
    const next = await persistWallpaperFile({ ...input, previous });
    await savePreferences({ wallpaper: next });
  };

  const setWallpaperFromGallery = async (id: string) => {
    const previous = currentWallpaper();
    await deleteWallpaperSourceFile(previous);
    await savePreferences({ wallpaper: { kind: "gallery", id } });
  };

  const removeWallpaper = async () => {
    const previous = currentWallpaper();
    await deleteWallpaperSourceFile(previous);
    await savePreferences({ wallpaper: null });
  };

  const setWallpaperAnimate = (value: boolean) => updatePreferences({ wallpaperAnimate: value });
  const setWallpaperDim = (value: number) => updatePreferences({ wallpaperDim: value });

  const preferencesValue = useMemo(
    (): AppearancePreferencesState => ({
      appearance,
      themeId,
      themeIds,
      customThemes,
      saveCustomTheme,
      removeCustomTheme,
      themeMode,
      androidNavigationStyle,
      setAndroidNavigationStyle,
      themeAppearance,
      systemColorsAvailable: isSystemColorsAvailable,
      systemColorsActive,
      themeVariables,
      themeVariablesByAppearance,
      systemColorPalettes,
      setThemeIdForAppearance,
      setThemeIdForBothAppearances,
      setThemeMode,
      setBaseFontSize,
      fontId,
      fontFamilies: MOBILE_FONT_FAMILIES[fontId],
      setFontId,
      monoFontId,
      monoFontFamily: MOBILE_MONO_FONT_FAMILIES[monoFontId],
      setMonoFontId,
      setTerminalFontSize,
      setCodeFontSize,
      setCodeWordBreak,
      mathRenderingEnabled,
      setMathRenderingEnabled,
      wallpaper: wallpaperPreferences.wallpaper,
      wallpaperAnimate: wallpaperPreferences.wallpaperAnimate,
      wallpaperDim: wallpaperPreferences.wallpaperDim,
      setWallpaperFromPicker,
      setWallpaperFromGallery,
      removeWallpaper,
      setWallpaperAnimate,
      setWallpaperDim,
    }),
    [
      appearance,
      themeId,
      themeIds,
      customThemes,
      saveCustomTheme,
      removeCustomTheme,
      themeMode,
      androidNavigationStyle,
      setAndroidNavigationStyle,
      themeAppearance,
      systemColorsActive,
      themeVariables,
      themeVariablesByAppearance,
      systemColorPalettes,
      setThemeIdForAppearance,
      setThemeIdForBothAppearances,
      setThemeMode,
      setBaseFontSize,
      fontId,
      setFontId,
      monoFontId,
      setMonoFontId,
      setTerminalFontSize,
      setCodeFontSize,
      setCodeWordBreak,
      mathRenderingEnabled,
      setMathRenderingEnabled,
      wallpaperPreferences,
      setWallpaperFromPicker,
      setWallpaperFromGallery,
      removeWallpaper,
      setWallpaperAnimate,
      setWallpaperDim,
    ],
  );

  const valueWithReady = useMemo(
    (): AppearancePreferencesContextValue => ({
      ...preferencesValue,
      isReady,
    }),
    [preferencesValue, isReady],
  );

  return (
    <AppearancePreferencesReadyContext.Provider value={isReady}>
      <AppearancePreferencesContext.Provider value={preferencesValue}>
        <AppearancePreferencesWithReadyContext.Provider value={valueWithReady}>
          {props.children}
        </AppearancePreferencesWithReadyContext.Provider>
      </AppearancePreferencesContext.Provider>
    </AppearancePreferencesReadyContext.Provider>
  );
}

export function useAppearancePreferencesReady(): boolean {
  const ready = use(AppearancePreferencesReadyContext);
  if (ready === null) {
    throw new Error(
      "useAppearancePreferencesReady must be used within AppearancePreferencesProvider",
    );
  }
  return ready;
}

export function useAppearancePreferences(): AppearancePreferencesContextValue {
  const context = use(AppearancePreferencesWithReadyContext);
  if (!context) {
    throw new Error("useAppearancePreferences must be used within AppearancePreferencesProvider");
  }
  return context;
}

export function useAndroidFloatingTabs() {
  const context = use(AppearancePreferencesContext);
  if (!context) {
    throw new Error("useAndroidFloatingTabs must be used within AppearancePreferencesProvider");
  }
  return Platform.OS === "android" && context.androidNavigationStyle === "one-ui";
}
