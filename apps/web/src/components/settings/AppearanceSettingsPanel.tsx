import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ScoutColor, ScoutExpression } from "@drgloo/contracts/settings";
import { scoutColors, scoutExpressions } from "@drgloo/shared/scout";
import { ScoutIcon, useScoutFace } from "../TempoWordmark";
import { ChatPetSettings } from "./ChatPetSettings";
import type { CSSProperties } from "react";
import { useState, useSyncExternalStore } from "react";
import { msg, useGT } from "gt-react";
import { useMessages } from "../../i18n/messages";
import {
  DEFAULT_ENVIRONMENT_IDENTIFICATION_MODE,
  DEFAULT_UNIFIED_SETTINGS,
  type BackgroundPlaybackSpeed,
  BackgroundEffect,
  BackgroundMotionSpeed,
  BackgroundStillMotion,
  type ChatWidth,
  type HtmlPreviewWidth,
  type EffortDisplay,
  type EnvironmentIdentificationMode,
  MAX_APPEARANCE_CONTRAST,
  MAX_BACKGROUND_BLUR,
  MAX_BACKGROUND_DIM,
  MAX_GLASS_OPACITY,
  MAX_PANEL_ANIMATION_DURATION_MS,
  MIN_APPEARANCE_CONTRAST,
  MIN_BACKGROUND_BLUR,
  MIN_BACKGROUND_DIM,
  MIN_GLASS_OPACITY,
  MIN_PANEL_ANIMATION_DURATION_MS,
} from "@drgloo/contracts/settings";
import {
  resolveSidebarStageBackdropVariant,
  type SidebarStageBackdropVariant,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { useCustomThemes } from "../../hooks/useCustomThemes";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useTheme } from "../../hooks/useTheme";
import { getThemeBackgroundThemeId, subscribeThemeBackgroundDisplay } from "../../themeBackground";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { Switch } from "../ui/switch";
import { ThemeLibrary } from "./ThemeSettings";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useSearchableSetting, useSettingsSubsection } from "./settingsSearch";
import { AdvancedSettings } from "./AdvancedSettings";
import { PanelAnimationsPreview } from "./PanelAnimationsPreview";
import { TypographySection } from "./TypographySettings";
import { SidebarRowLayoutRow } from "./SidebarRowLayoutRow";
import { ThreadDetailsItemsRow } from "./ThreadDetailsItemsRow";

const ENVIRONMENT_IDENTIFICATION_LABELS: Record<EnvironmentIdentificationMode, string> = {
  artwork: msg("Artwork"),
  "nightly-artwork": msg("Nightly artwork"),
  "dev-artwork": msg("Dev artwork"),
  pill: msg("Version pill"),
  none: msg("None"),
};

// The default "artwork" follows the running channel, so it is labeled as that channel's art,
// or as "None" on Latest. The other channel's art is offered as a fixed choice.
function environmentIdentificationOptions(
  stageVariant: SidebarStageBackdropVariant | null,
): ReadonlyArray<readonly [EnvironmentIdentificationMode, string]> {
  if (stageVariant === "dev") {
    return [
      ["artwork", msg("Dev artwork")],
      ["nightly-artwork", msg("Nightly artwork")],
      ["pill", msg("Version pill")],
      ["none", msg("None")],
    ];
  }
  if (stageVariant === "nightly") {
    return [
      ["artwork", msg("Nightly artwork")],
      ["dev-artwork", msg("Dev artwork")],
      ["pill", msg("Version pill")],
      ["none", msg("None")],
    ];
  }
  return [
    ["artwork", msg("None")],
    ["nightly-artwork", msg("Nightly artwork")],
    ["dev-artwork", msg("Dev artwork")],
  ];
}

const CHAT_WIDTH_LABELS: Record<ChatWidth, string> = {
  comfortable: msg("Comfortable"),
  wide: msg("Wide"),
  full: msg("Full", { $context: "chat width" }),
};

const HTML_PREVIEW_WIDTH_LABELS: Record<HtmlPreviewWidth, string> = {
  chat: msg("Match chat", { $context: "HTML preview width" }),
  wide: CHAT_WIDTH_LABELS.wide,
  full: CHAT_WIDTH_LABELS.full,
};

const EFFORT_DISPLAY_LABELS: Record<EffortDisplay, string> = {
  label: msg("Word", { $context: "show effort as a word" }),
  bars: msg("Bars", { $context: "show effort as bars" }),
};

const PLAYBACK_SPEED_LABELS: Record<BackgroundPlaybackSpeed, string> = {
  0.5: msg("0.5×"),
  0.75: msg("0.75×"),
  1: msg("1×"),
};

const STILL_MOTION_LABELS: Record<BackgroundStillMotion, string> = {
  none: msg("None", { $context: "still image motion" }),
  drift: msg("Drift", { $context: "still image motion: slow wandering pan and zoom" }),
  zoom: msg("Zoom", { $context: "still image motion: slowly zooms in and out" }),
  pan: msg("Pan", { $context: "still image motion: slides side to side" }),
  sway: msg("Sway", { $context: "still image motion: gently rocks left and right" }),
  kenBurns: msg("Ken Burns", {
    $context: "still image motion: documentary-style zoom into one corner, then another",
  }),
  orbit: msg("Orbit", { $context: "still image motion: travels in a slow circle" }),
  breathe: msg("Breathe", { $context: "still image motion: very subtle slow pulse" }),
  rise: msg("Rise", { $context: "still image motion: slow vertical travel" }),
  parallax: msg("Follow pointer", {
    $context: "still image motion: shifts opposite the mouse pointer",
  }),
  scroll: msg("Follow scroll", {
    $context: "still image motion: shifts as the conversation scrolls",
  }),
  activity: msg("Agent activity", {
    $context: "still image motion: moves only while an agent is working",
  }),
  shuffle: msg("Shuffle", {
    $context: "still image motion: rotates through the looping motions",
  }),
};

const STILL_MOTION_GROUPS: ReadonlyArray<{
  readonly label: string;
  readonly motions: ReadonlyArray<BackgroundStillMotion>;
}> = [
  {
    label: msg("Loops", { $context: "group of still image motions that repeat on their own" }),
    motions: ["drift", "zoom", "pan", "sway", "kenBurns", "orbit", "breathe", "rise", "shuffle"],
  },
  {
    label: msg("Reactive", { $context: "group of still image motions that respond to the user" }),
    motions: ["parallax", "scroll", "activity"],
  },
];

const MOTION_SPEED_LABELS: Record<BackgroundMotionSpeed, string> = {
  0.5: msg("Slow", { $context: "background motion speed" }),
  1: msg("Normal", { $context: "background motion speed" }),
  2: msg("Fast", { $context: "background motion speed" }),
};

const BACKGROUND_EFFECT_LABELS: Record<BackgroundEffect, string> = {
  none: msg("None", { $context: "background effect" }),
  colorShift: msg("Color shift", { $context: "background effect: colors slowly cycle" }),
  aurora: msg("Aurora", { $context: "background effect: soft moving glows of color" }),
  dayNight: msg("Day and night", {
    $context: "background effect: brightness and warmth follow the local time",
  }),
  shimmer: msg("Shimmer", { $context: "background effect: a band of light sweeps across" }),
};

export function AppearanceSettingsPanel() {
  const subsection = useSettingsSubsection();
  const searchableSetting = useSearchableSetting();
  const {
    appearanceMode,
    refreshTheme,
    resolvedTheme,
    setAppearanceMode,
    setTheme,
    setThemeHalf,
    theme,
    themeHalves,
  } = useTheme();
  const gt = useGT();
  const m = useMessages();
  const customThemes = useCustomThemes();
  const [isImportThemeOpen, setIsImportThemeOpen] = useState(false);
  const settings = useScopedSettings();
  const scoutFace = useScoutFace();
  const updateSettings = useUpdateScopedSettings();
  const backgroundThemeId = useSyncExternalStore(
    subscribeThemeBackgroundDisplay,
    getThemeBackgroundThemeId,
  );
  const motionThemeId = settings.backgroundMotionPerTheme ? backgroundThemeId : undefined;
  const themeStillMotion =
    motionThemeId === undefined ? undefined : settings.backgroundStillMotionByTheme[motionThemeId];
  const stillMotion = themeStillMotion ?? settings.backgroundStillMotion;
  const stillMotionIsCustom =
    motionThemeId === undefined
      ? settings.backgroundStillMotion !== DEFAULT_UNIFIED_SETTINGS.backgroundStillMotion
      : themeStillMotion !== undefined;
  const setStillMotion = (motion: BackgroundStillMotion) =>
    updateSettings(
      motionThemeId === undefined
        ? { backgroundStillMotion: motion }
        : {
            backgroundStillMotionByTheme: {
              ...settings.backgroundStillMotionByTheme,
              [motionThemeId]: motion,
            },
          },
    );
  const resetStillMotion = () => {
    if (motionThemeId === undefined) {
      updateSettings({ backgroundStillMotion: DEFAULT_UNIFIED_SETTINGS.backgroundStillMotion });
      return;
    }
    updateSettings({
      backgroundStillMotionByTheme: Object.fromEntries(
        Object.entries(settings.backgroundStillMotionByTheme).filter(
          ([themeId]) => themeId !== motionThemeId,
        ),
      ),
    });
  };
  const environmentStageLabel = useEnvironmentStageLabel();
  const environmentStageVariant = resolveSidebarStageBackdropVariant(environmentStageLabel);
  const environmentIdentificationOptionList =
    environmentIdentificationOptions(environmentStageVariant);
  const environmentIdentificationLabel = m(
    environmentIdentificationOptionList.find(
      ([value]) => value === settings.environmentIdentificationMode,
    )?.[1] ?? ENVIRONMENT_IDENTIFICATION_LABELS[settings.environmentIdentificationMode],
  );
  const effectiveEnvironmentIdentificationMode = useEnvironmentIdentificationMode();
  const themeHidesEnvironmentArtwork =
    effectiveEnvironmentIdentificationMode === "pill" &&
    resolveSidebarStageBackdropVariant(
      environmentStageLabel,
      settings.environmentIdentificationMode,
    ) !== null;
  const environmentIdentificationDescription = themeHidesEnvironmentArtwork
    ? environmentStageVariant
      ? gt("Only built-in themes show artwork, so this theme shows the version pill.")
      : gt("Only built-in themes show artwork.")
    : environmentStageVariant
      ? gt("Choose how Dev and Nightly environments are identified.")
      : gt("Show Dev or Nightly artwork in the sidebar header.");
  const glassOpacityRatio =
    (settings.glassOpacity - MIN_GLASS_OPACITY) / (MAX_GLASS_OPACITY - MIN_GLASS_OPACITY);
  const glassOpacitySliderStyle = {
    "--settings-slider-progress": `${glassOpacityRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - glassOpacityRatio}rem`,
  } as CSSProperties;
  const appearanceContrastRatio =
    (settings.appearanceContrast - MIN_APPEARANCE_CONTRAST) /
    (MAX_APPEARANCE_CONTRAST - MIN_APPEARANCE_CONTRAST);
  const appearanceContrastSliderStyle = {
    "--settings-slider-progress": `${appearanceContrastRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - appearanceContrastRatio}rem`,
  } as CSSProperties;
  const panelAnimationDurationRatio =
    (settings.panelAnimationDurationMs - MIN_PANEL_ANIMATION_DURATION_MS) /
    (MAX_PANEL_ANIMATION_DURATION_MS - MIN_PANEL_ANIMATION_DURATION_MS);
  const panelAnimationDurationSliderStyle = {
    "--settings-slider-progress": `${panelAnimationDurationRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - panelAnimationDurationRatio}rem`,
  } as CSSProperties;
  const backgroundBlurRatio =
    (settings.backgroundBlur - MIN_BACKGROUND_BLUR) / (MAX_BACKGROUND_BLUR - MIN_BACKGROUND_BLUR);
  const backgroundBlurSliderStyle = {
    "--settings-slider-progress": `${backgroundBlurRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - backgroundBlurRatio}rem`,
  } as CSSProperties;
  const backgroundDimRatio =
    (settings.backgroundDim - MIN_BACKGROUND_DIM) / (MAX_BACKGROUND_DIM - MIN_BACKGROUND_DIM);
  const backgroundDimSliderStyle = {
    "--settings-slider-progress": `${backgroundDimRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - backgroundDimRatio}rem`,
  } as CSSProperties;

  return (
    <SettingsPageContainer>
      <SettingsSection {...subsection("appearance")} variant="plain" hideTitle>
        <div id={searchableSetting("theme").id}>
          <ThemeLibrary
            appearanceMode={appearanceMode}
            customThemes={customThemes}
            initialAppearance={resolvedTheme}
            refreshTheme={refreshTheme}
            isImportOpen={isImportThemeOpen}
            setAppearanceMode={setAppearanceMode}
            setTheme={setTheme}
            setThemeHalf={setThemeHalf}
            theme={theme}
            themeHalves={themeHalves}
            onImportOpenChange={setIsImportThemeOpen}
          />
        </div>
      </SettingsSection>

      <ChatPetSettings />

      <SettingsSection {...subsection("appearance-interface")}>
        <SettingsRow
          {...searchableSetting("scout")}
          description={
            window.desktopBridge?.setScoutIcon
              ? gt("Customize the app icon on this device.")
              : gt("Customize the in-app icon on this device.")
          }
          resetAction={
            settings.scoutAuto !== DEFAULT_UNIFIED_SETTINGS.scoutAuto ||
            settings.scoutColor !== "mint" ||
            settings.scoutExpression !== "classic" ? (
              <SettingResetButton
                ariaLabel={gt("Reset Scout")}
                onClick={() =>
                  updateSettings({
                    scoutAuto: DEFAULT_UNIFIED_SETTINGS.scoutAuto,
                    scoutColor: "mint",
                    scoutExpression: "classic",
                  })
                }
              />
            ) : null
          }
          control={
            <div className="flex items-center gap-4">
              <ScoutIcon
                className="size-16"
                aria-hidden
                palette={settings.scoutColor}
                expression={scoutFace}
              />
              <div className="grid gap-0.5">
                <div role="group" aria-label={gt("Color")} className="flex">
                  {ScoutColor.literals.map((color) => (
                    <SharedTooltipTrigger
                      key={color}
                      label={m(scoutColors[color].label)}
                      render={
                        <button
                          type="button"
                          aria-label={m(scoutColors[color].label)}
                          aria-pressed={settings.scoutColor === color}
                          className="size-9 rounded-full p-1 aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-foreground"
                          onClick={() => updateSettings({ scoutColor: color })}
                        >
                          <span
                            className="block size-7 rounded-full border border-foreground/15"
                            style={{ backgroundColor: scoutColors[color].background }}
                          />
                        </button>
                      }
                    />
                  ))}
                </div>
                <div role="group" aria-label={gt("Expression")} className="flex">
                  {ScoutExpression.literals.map((expression) => (
                    <SharedTooltipTrigger
                      key={expression}
                      label={m(scoutExpressions[expression].label)}
                      render={
                        <button
                          type="button"
                          aria-label={m(scoutExpressions[expression].label)}
                          aria-pressed={settings.scoutExpression === expression}
                          className="size-9 rounded-lg p-1 aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-foreground"
                          onClick={() => updateSettings({ scoutExpression: expression })}
                        >
                          <ScoutIcon
                            palette={settings.scoutColor}
                            expression={expression}
                            aria-hidden
                          />
                        </button>
                      }
                    />
                  ))}
                </div>
              </div>
            </div>
          }
        />

        <SettingsRow
          {...searchableSetting("scout-auto")}
          description={gt(
            "Scout reacts to work, requests and results, then returns to your chosen expression.",
          )}
          control={
            <Switch
              checked={settings.scoutAuto}
              onCheckedChange={(scoutAuto) => updateSettings({ scoutAuto })}
              aria-label={gt("React to agent activity")}
            />
          }
        />
        <SettingsRow
          {...searchableSetting("setting-appearance-contrast")}
          description={gt("Adjust the contrast of colors and borders across the interface.")}
          resetAction={
            settings.appearanceContrast !== DEFAULT_UNIFIED_SETTINGS.appearanceContrast ? (
              <SettingResetButton
                ariaLabel={gt("Reset contrast to default")}
                onClick={() =>
                  updateSettings({
                    appearanceContrast: DEFAULT_UNIFIED_SETTINGS.appearanceContrast,
                  })
                }
              />
            ) : null
          }
          control={
            <div className="flex w-full items-center gap-3 sm:w-52">
              <output
                className="min-w-12 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                htmlFor="appearance-contrast"
              >
                {settings.appearanceContrast}%
              </output>
              <input
                aria-label={gt("Contrast")}
                className="settings-slider min-w-0 flex-1"
                id="appearance-contrast"
                max={MAX_APPEARANCE_CONTRAST}
                min={MIN_APPEARANCE_CONTRAST}
                onChange={(event) => {
                  const appearanceContrast = Number(event.currentTarget.value);
                  if (
                    Number.isInteger(appearanceContrast) &&
                    appearanceContrast >= MIN_APPEARANCE_CONTRAST &&
                    appearanceContrast <= MAX_APPEARANCE_CONTRAST
                  ) {
                    updateSettings({ appearanceContrast });
                  }
                }}
                step={5}
                style={appearanceContrastSliderStyle}
                type="range"
                value={settings.appearanceContrast}
              />
            </div>
          }
        />

        <SettingsRow
          {...searchableSetting("setting-glass-opacity")}
          description={gt(
            "Higher values make menus, dialogs, and the composer more solid. Lower values reveal theme background images.",
          )}
          resetAction={
            settings.glassOpacity !== DEFAULT_UNIFIED_SETTINGS.glassOpacity ? (
              <SettingResetButton
                ariaLabel={gt("Reset glass opacity to default")}
                onClick={() =>
                  updateSettings({ glassOpacity: DEFAULT_UNIFIED_SETTINGS.glassOpacity })
                }
              />
            ) : null
          }
          control={
            <div className="flex w-full items-center gap-3 sm:w-52">
              <output
                className="min-w-12 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                htmlFor="glass-opacity"
              >
                {settings.glassOpacity}%
              </output>
              <input
                aria-label={gt("Glass opacity")}
                className="settings-slider min-w-0 flex-1"
                id="glass-opacity"
                max={MAX_GLASS_OPACITY}
                min={MIN_GLASS_OPACITY}
                onChange={(event) => {
                  const glassOpacity = Number(event.currentTarget.value);
                  if (
                    Number.isInteger(glassOpacity) &&
                    glassOpacity >= MIN_GLASS_OPACITY &&
                    glassOpacity <= MAX_GLASS_OPACITY
                  ) {
                    updateSettings({ glassOpacity });
                  }
                }}
                step={5}
                style={glassOpacitySliderStyle}
                type="range"
                value={settings.glassOpacity}
              />
            </div>
          }
        />

        <SettingsRow
          {...searchableSetting("shared-panel-width")}
          description={gt(
            "Use one right panel width in every thread. When off, each thread keeps its own width.",
          )}
          resetAction={
            settings.sharedPanelWidth !== DEFAULT_UNIFIED_SETTINGS.sharedPanelWidth ? (
              <SettingResetButton
                ariaLabel={gt("Reset shared panel width to default")}
                onClick={() =>
                  updateSettings({ sharedPanelWidth: DEFAULT_UNIFIED_SETTINGS.sharedPanelWidth })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.sharedPanelWidth}
              onCheckedChange={(checked) => updateSettings({ sharedPanelWidth: Boolean(checked) })}
              aria-label={gt("Use the same right panel width in every thread")}
            />
          }
        />

        <SettingsRow
          {...searchableSetting("chat-width")}
          description={gt("Set how wide messages and the composer can grow on large screens.")}
          resetAction={
            settings.chatWidth !== DEFAULT_UNIFIED_SETTINGS.chatWidth ? (
              <SettingResetButton
                ariaLabel={gt("Reset chat width to default")}
                onClick={() => updateSettings({ chatWidth: DEFAULT_UNIFIED_SETTINGS.chatWidth })}
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.chatWidth}
                onValueChange={(value) => {
                  if (value === "comfortable" || value === "wide" || value === "full")
                    updateSettings({ chatWidth: value });
                }}
              >
                <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt("Chat width")}>
                  <SelectValue>{m(CHAT_WIDTH_LABELS[settings.chatWidth])}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="comfortable">{gt("Comfortable (default)")}</SelectItem>
                  <SelectItem value="wide">{m(CHAT_WIDTH_LABELS.wide)}</SelectItem>
                  <SelectItem value="full">{m(CHAT_WIDTH_LABELS.full)}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <SettingsRow
          {...searchableSetting("html-preview-width")}
          description={gt(
            "Let HTML previews in a chat grow wider than its messages, which stay centered.",
          )}
          resetAction={
            settings.htmlPreviewWidth !== DEFAULT_UNIFIED_SETTINGS.htmlPreviewWidth ? (
              <SettingResetButton
                ariaLabel={gt("Reset HTML preview width to default")}
                onClick={() =>
                  updateSettings({ htmlPreviewWidth: DEFAULT_UNIFIED_SETTINGS.htmlPreviewWidth })
                }
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.htmlPreviewWidth}
                onValueChange={(value) => {
                  if (value === "chat" || value === "wide" || value === "full")
                    updateSettings({ htmlPreviewWidth: value });
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full min-w-0"
                  aria-label={gt("HTML preview width")}
                >
                  <SelectValue>
                    {m(HTML_PREVIEW_WIDTH_LABELS[settings.htmlPreviewWidth])}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="chat">{gt("Match chat (default)")}</SelectItem>
                  <SelectItem value="wide">{m(HTML_PREVIEW_WIDTH_LABELS.wide)}</SelectItem>
                  <SelectItem value="full">{m(HTML_PREVIEW_WIDTH_LABELS.full)}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <SidebarRowLayoutRow />
        <ThreadDetailsItemsRow />
        <SettingsRow
          {...searchableSetting("effort-display")}
          description={gt(
            "Show reasoning effort in the composer as its name, such as High, or as bars.",
          )}
          resetAction={
            settings.effortDisplay !== DEFAULT_UNIFIED_SETTINGS.effortDisplay ? (
              <SettingResetButton
                ariaLabel={gt("Reset effort display to default")}
                onClick={() =>
                  updateSettings({ effortDisplay: DEFAULT_UNIFIED_SETTINGS.effortDisplay })
                }
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.effortDisplay}
                onValueChange={(value) => {
                  if (value === "bars" || value === "label")
                    updateSettings({ effortDisplay: value });
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full min-w-0"
                  aria-label={gt("Effort display")}
                >
                  <SelectValue>{m(EFFORT_DISPLAY_LABELS[settings.effortDisplay])}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="label">{gt("Word (default)")}</SelectItem>
                  <SelectItem value="bars">{m(EFFORT_DISPLAY_LABELS.bars)}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <SettingsRow
          {...searchableSetting("math-rendering")}
          description={gt(
            "Typeset LaTeX math, such as $x^2$ or \\[x^2\\], in messages and Markdown previews. The composer keeps TeX source editable.",
          )}
          resetAction={
            settings.mathRenderingEnabled !== DEFAULT_UNIFIED_SETTINGS.mathRenderingEnabled ? (
              <SettingResetButton
                ariaLabel={gt("Reset math rendering to default")}
                onClick={() =>
                  updateSettings({
                    mathRenderingEnabled: DEFAULT_UNIFIED_SETTINGS.mathRenderingEnabled,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.mathRenderingEnabled}
              onCheckedChange={(checked) =>
                updateSettings({ mathRenderingEnabled: Boolean(checked) })
              }
              aria-label={gt("Render math")}
            />
          }
        />
        <AdvancedSettings
          targetIds={[
            searchableSetting("panel-animations").id,
            searchableSetting("environment-identification").id,
            searchableSetting("composer-context").id,
          ]}
        >
          <SettingsRow
            {...searchableSetting("panel-animations")}
            description={gt("Set how fast panels open and close.")}
            control={
              <div className="grid w-full grid-cols-[5rem_minmax(0,1fr)] items-center gap-3 sm:w-auto sm:grid-cols-[7rem_13rem] sm:gap-4">
                <PanelAnimationsPreview durationMs={settings.panelAnimationDurationMs} />
                <div className="flex w-full items-center gap-3">
                  <output
                    className="min-w-16 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                    htmlFor="panel-animation-duration"
                  >
                    {settings.panelAnimationDurationMs} ms
                  </output>
                  <input
                    aria-label={gt("Panel animation duration")}
                    className="settings-slider min-w-0 flex-1"
                    id="panel-animation-duration"
                    max={MAX_PANEL_ANIMATION_DURATION_MS}
                    min={MIN_PANEL_ANIMATION_DURATION_MS}
                    onChange={(event) => {
                      const panelAnimationDurationMs = Number(event.currentTarget.value);
                      if (
                        Number.isInteger(panelAnimationDurationMs) &&
                        panelAnimationDurationMs >= MIN_PANEL_ANIMATION_DURATION_MS &&
                        panelAnimationDurationMs <= MAX_PANEL_ANIMATION_DURATION_MS
                      ) {
                        updateSettings({ panelAnimationDurationMs });
                      }
                    }}
                    step={25}
                    style={panelAnimationDurationSliderStyle}
                    type="range"
                    value={settings.panelAnimationDurationMs}
                  />
                </div>
              </div>
            }
            resetAction={
              settings.panelAnimationDurationMs !==
              DEFAULT_UNIFIED_SETTINGS.panelAnimationDurationMs ? (
                <SettingResetButton
                  ariaLabel={gt("Reset panel animations to default")}
                  onClick={() =>
                    updateSettings({
                      panelAnimationDurationMs: DEFAULT_UNIFIED_SETTINGS.panelAnimationDurationMs,
                    })
                  }
                />
              ) : null
            }
          />
          <SettingsRow
            {...searchableSetting("environment-identification")}
            description={environmentIdentificationDescription}
            resetAction={
              settings.environmentIdentificationMode !== DEFAULT_ENVIRONMENT_IDENTIFICATION_MODE ? (
                <SettingResetButton
                  ariaLabel={gt("Reset environment identification to default")}
                  onClick={() =>
                    updateSettings({
                      environmentIdentificationMode: DEFAULT_ENVIRONMENT_IDENTIFICATION_MODE,
                    })
                  }
                />
              ) : null
            }
            control={
              <Select
                value={settings.environmentIdentificationMode}
                onValueChange={(value) => {
                  const option = environmentIdentificationOptionList.find(
                    ([optionValue]) => optionValue === value,
                  );
                  if (option) updateSettings({ environmentIdentificationMode: option[0] });
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full sm:w-40"
                  aria-label={gt("Environment identification")}
                >
                  <SelectValue>{environmentIdentificationLabel}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  {environmentIdentificationOptionList.map(([value, label]) => (
                    <SelectItem hideIndicator key={value} value={value}>
                      {m(label)}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            }
          />
          <SettingsRow
            {...searchableSetting("composer-context")}
            description={gt(
              "Keep branch and worktree controls below the composer after a thread starts.",
            )}
            resetAction={
              settings.persistComposerContextStrip !==
              DEFAULT_UNIFIED_SETTINGS.persistComposerContextStrip ? (
                <SettingResetButton
                  ariaLabel={gt("Reset composer context to default")}
                  onClick={() =>
                    updateSettings({
                      persistComposerContextStrip:
                        DEFAULT_UNIFIED_SETTINGS.persistComposerContextStrip,
                    })
                  }
                />
              ) : null
            }
            control={
              <Switch
                checked={settings.persistComposerContextStrip}
                onCheckedChange={(checked) =>
                  updateSettings({ persistComposerContextStrip: Boolean(checked) })
                }
                aria-label={gt("Keep composer context visible in active threads")}
              />
            }
          />
        </AdvancedSettings>
      </SettingsSection>

      <SettingsSection id="appearance-background" title={gt("Background")}>
        <SettingsRow
          {...searchableSetting("animate-backgrounds")}
          description={gt(
            "Play animated theme backgrounds while this is on. They pause when Tempo is hidden or minimized, under reduced motion, and when unfocused if Pause when unfocused is on.",
          )}
          resetAction={
            settings.animateBackgrounds !== DEFAULT_UNIFIED_SETTINGS.animateBackgrounds ? (
              <SettingResetButton
                ariaLabel={gt("Reset animate backgrounds to default")}
                onClick={() =>
                  updateSettings({
                    animateBackgrounds: DEFAULT_UNIFIED_SETTINGS.animateBackgrounds,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.animateBackgrounds}
              onCheckedChange={(checked) =>
                updateSettings({ animateBackgrounds: Boolean(checked) })
              }
              aria-label={gt("Animate backgrounds")}
            />
          }
        />

        <SettingsRow
          {...searchableSetting("background-pause-on-blur")}
          description={gt(
            "Pause animated backgrounds when another window has focus. They still pause when Tempo is hidden or minimized, and under reduced motion.",
          )}
          resetAction={
            settings.backgroundPauseOnBlur !== DEFAULT_UNIFIED_SETTINGS.backgroundPauseOnBlur ? (
              <SettingResetButton
                ariaLabel={gt("Reset pause when unfocused to default")}
                onClick={() =>
                  updateSettings({
                    backgroundPauseOnBlur: DEFAULT_UNIFIED_SETTINGS.backgroundPauseOnBlur,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.backgroundPauseOnBlur}
              onCheckedChange={(checked) =>
                updateSettings({ backgroundPauseOnBlur: Boolean(checked) })
              }
              aria-label={gt("Pause when unfocused")}
            />
          }
        />

        <SettingsRow
          {...searchableSetting("background-still-motion")}
          description={
            motionThemeId === undefined
              ? gt("How a static background moves while Animate backgrounds is on.")
              : gt("How this theme's static background moves while Animate backgrounds is on.")
          }
          resetAction={
            stillMotionIsCustom ? (
              <SettingResetButton
                ariaLabel={gt("Reset still image motion to default")}
                onClick={resetStillMotion}
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={stillMotion}
                onValueChange={(value) => {
                  const motion = BackgroundStillMotion.literals.find(
                    (candidate) => candidate === value,
                  );
                  if (motion) setStillMotion(motion);
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full min-w-0"
                  aria-label={gt("Still image motion")}
                >
                  <SelectValue>{m(STILL_MOTION_LABELS[stillMotion])}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="none">{m(STILL_MOTION_LABELS.none)}</SelectItem>
                  {STILL_MOTION_GROUPS.map((group) => (
                    <SelectGroup key={group.label}>
                      <SelectGroupLabel>{m(group.label)}</SelectGroupLabel>
                      {group.motions.map((motion) => (
                        <SelectItem key={motion} value={motion}>
                          {m(STILL_MOTION_LABELS[motion])}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          }
        />

        <SettingsRow
          {...searchableSetting("background-motion-per-theme")}
          description={gt(
            "Remember a still image motion for each theme instead of sharing one across all of them.",
          )}
          resetAction={
            settings.backgroundMotionPerTheme !==
            DEFAULT_UNIFIED_SETTINGS.backgroundMotionPerTheme ? (
              <SettingResetButton
                ariaLabel={gt("Reset motion per theme to default")}
                onClick={() =>
                  updateSettings({
                    backgroundMotionPerTheme: DEFAULT_UNIFIED_SETTINGS.backgroundMotionPerTheme,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.backgroundMotionPerTheme}
              onCheckedChange={(checked) =>
                updateSettings({ backgroundMotionPerTheme: Boolean(checked) })
              }
              aria-label={gt("Motion per theme")}
            />
          }
        />

        <SettingsRow
          {...searchableSetting("background-motion-speed")}
          description={gt("How fast still image motion and background effects play.")}
          resetAction={
            settings.backgroundMotionSpeed !== DEFAULT_UNIFIED_SETTINGS.backgroundMotionSpeed ? (
              <SettingResetButton
                ariaLabel={gt("Reset motion speed to default")}
                onClick={() =>
                  updateSettings({
                    backgroundMotionSpeed: DEFAULT_UNIFIED_SETTINGS.backgroundMotionSpeed,
                  })
                }
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={String(settings.backgroundMotionSpeed)}
                onValueChange={(value) => {
                  const speed = BackgroundMotionSpeed.literals.find(
                    (candidate) => String(candidate) === value,
                  );
                  if (speed !== undefined) updateSettings({ backgroundMotionSpeed: speed });
                }}
              >
                <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt("Motion speed")}>
                  <SelectValue>
                    {m(MOTION_SPEED_LABELS[settings.backgroundMotionSpeed])}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  {BackgroundMotionSpeed.literals.map((speed) => (
                    <SelectItem key={speed} value={String(speed)}>
                      {m(MOTION_SPEED_LABELS[speed])}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          }
        />

        <SettingsRow
          {...searchableSetting("background-effect")}
          description={gt("A light effect over any background while Animate backgrounds is on.")}
          resetAction={
            settings.backgroundEffect !== DEFAULT_UNIFIED_SETTINGS.backgroundEffect ? (
              <SettingResetButton
                ariaLabel={gt("Reset background effect to default")}
                onClick={() =>
                  updateSettings({ backgroundEffect: DEFAULT_UNIFIED_SETTINGS.backgroundEffect })
                }
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.backgroundEffect}
                onValueChange={(value) => {
                  const effect = BackgroundEffect.literals.find((candidate) => candidate === value);
                  if (effect) updateSettings({ backgroundEffect: effect });
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full min-w-0"
                  aria-label={gt("Background effect")}
                >
                  <SelectValue>
                    {m(BACKGROUND_EFFECT_LABELS[settings.backgroundEffect])}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  {BackgroundEffect.literals.map((effect) => (
                    <SelectItem key={effect} value={effect}>
                      {m(BACKGROUND_EFFECT_LABELS[effect])}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          }
        />

        <SettingsRow
          {...searchableSetting("setting-background-blur")}
          description={gt(
            "How strongly surfaces blur the wallpaper. Lower values let motion show through.",
          )}
          resetAction={
            settings.backgroundBlur !== DEFAULT_UNIFIED_SETTINGS.backgroundBlur ? (
              <SettingResetButton
                ariaLabel={gt("Reset background blur to default")}
                onClick={() =>
                  updateSettings({ backgroundBlur: DEFAULT_UNIFIED_SETTINGS.backgroundBlur })
                }
              />
            ) : null
          }
          control={
            <div className="flex w-full items-center gap-3 sm:w-52">
              <output
                className="min-w-12 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                htmlFor="background-blur"
              >
                {settings.backgroundBlur}%
              </output>
              <input
                aria-label={gt("Background blur")}
                className="settings-slider min-w-0 flex-1"
                id="background-blur"
                max={MAX_BACKGROUND_BLUR}
                min={MIN_BACKGROUND_BLUR}
                onChange={(event) => {
                  const backgroundBlur = Number(event.currentTarget.value);
                  if (
                    Number.isInteger(backgroundBlur) &&
                    backgroundBlur >= MIN_BACKGROUND_BLUR &&
                    backgroundBlur <= MAX_BACKGROUND_BLUR
                  ) {
                    updateSettings({ backgroundBlur });
                  }
                }}
                step={5}
                style={backgroundBlurSliderStyle}
                type="range"
                value={settings.backgroundBlur}
              />
            </div>
          }
        />

        <SettingsRow
          {...searchableSetting("setting-background-dim")}
          description={gt(
            "Tint the wallpaper toward the theme background color to keep text readable.",
          )}
          resetAction={
            settings.backgroundDim !== DEFAULT_UNIFIED_SETTINGS.backgroundDim ? (
              <SettingResetButton
                ariaLabel={gt("Reset background dim to default")}
                onClick={() =>
                  updateSettings({ backgroundDim: DEFAULT_UNIFIED_SETTINGS.backgroundDim })
                }
              />
            ) : null
          }
          control={
            <div className="flex w-full items-center gap-3 sm:w-52">
              <output
                className="min-w-12 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                htmlFor="background-dim"
              >
                {settings.backgroundDim}%
              </output>
              <input
                aria-label={gt("Background dim")}
                className="settings-slider min-w-0 flex-1"
                id="background-dim"
                max={MAX_BACKGROUND_DIM}
                min={MIN_BACKGROUND_DIM}
                onChange={(event) => {
                  const backgroundDim = Number(event.currentTarget.value);
                  if (
                    Number.isInteger(backgroundDim) &&
                    backgroundDim >= MIN_BACKGROUND_DIM &&
                    backgroundDim <= MAX_BACKGROUND_DIM
                  ) {
                    updateSettings({ backgroundDim });
                  }
                }}
                step={5}
                style={backgroundDimSliderStyle}
                type="range"
                value={settings.backgroundDim}
              />
            </div>
          }
        />

        <SettingsRow
          {...searchableSetting("background-playback-speed")}
          description={gt("Playback rate for video backgrounds.")}
          resetAction={
            settings.backgroundPlaybackSpeed !==
            DEFAULT_UNIFIED_SETTINGS.backgroundPlaybackSpeed ? (
              <SettingResetButton
                ariaLabel={gt("Reset playback speed to default")}
                onClick={() =>
                  updateSettings({
                    backgroundPlaybackSpeed: DEFAULT_UNIFIED_SETTINGS.backgroundPlaybackSpeed,
                  })
                }
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={String(settings.backgroundPlaybackSpeed)}
                onValueChange={(value) => {
                  const speed = Number(value);
                  if (speed === 0.5 || speed === 0.75 || speed === 1)
                    updateSettings({ backgroundPlaybackSpeed: speed });
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full min-w-0"
                  aria-label={gt("Playback speed")}
                >
                  <SelectValue>
                    {m(PLAYBACK_SPEED_LABELS[settings.backgroundPlaybackSpeed])}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="0.5">{m(PLAYBACK_SPEED_LABELS[0.5])}</SelectItem>
                  <SelectItem value="0.75">{m(PLAYBACK_SPEED_LABELS[0.75])}</SelectItem>
                  <SelectItem value="1">{m(PLAYBACK_SPEED_LABELS[1])}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />
      </SettingsSection>

      <TypographySection />
    </SettingsPageContainer>
  );
}
