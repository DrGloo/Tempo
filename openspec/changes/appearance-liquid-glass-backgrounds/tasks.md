## 1. Contracts & Background Playback Policy

- [x] 1.1 Add `backgroundPauseOnBlur` (boolean, default `false`) to unified client settings in `packages/contracts/src/settings.ts`, lower `MIN_GLASS_OPACITY` to `25`, and tune default `backgroundBlur` (`25`) and `backgroundDim` (`15`) for clearer out-of-the-box wallpaper visibility; update `packages/contracts/src/settings.test.ts`.
- [x] 1.2 Update `apps/web/src/themeBackground.ts` so `pauseConditionsActive()` pauses on `prefersReducedMotion`, `documentHidden`, or `backgroundPauseOnBlur && !windowInUse`, expose `setBackgroundPauseOnBlur(enabled)`, and update `apps/web/src/themeBackground.test.ts`.
- [x] 1.3 Wire `backgroundPauseOnBlur` in `apps/web/src/appInit.tsx`, add the "Pause when unfocused" row with reset action to `apps/web/src/components/settings/AppearanceSettingsPanel.tsx`, add it to `SettingsPanels.tsx` restore-defaults and `settingsSearch.ts` (plus `settingsSearch.test.ts`), and update `AGENTS.md` and `docs/user/appearance.md`.

## 2. Live Animated Previews (Web & Desktop)

- [x] 2.1 Update `apps/web/src/components/settings/ThemeBackgroundGalleryDialog.tsx` so hovering or focusing a gallery card plays a lightweight muted looping `<video>` preview (skipped under `prefers-reduced-motion`) and unmounts it on leave/blur.
- [x] 2.2 Update `apps/web/src/components/settings/ThemeBackgroundSection.tsx` so the background thumbnail renders a live muted looping `<video>` when a video background is active and `animateBackgrounds` is on (and reduced motion is off), falling back to the poster image otherwise; update `ThemeEditorPanel.browser.test.tsx`.

## 3. Decoupled Canvas Clarity & Liquid Glass Design System (Web & Desktop)

- [x] 3.1 Refactor `[data-theme-background]` rules in `apps/web/src/index.css` so `[data-slot="sidebar-inset"]` no longer paints the coupled `--glass-opacity` blanket or forced `brightness(0.6)`/`contrast(0.7)` filter over wallpapers, letting `--theme-background-blur` (clean 0–20 px scale) and `--theme-background-dim` govern canvas visibility while keeping sidebar and floating chrome on Liquid Glass.
- [x] 3.2 Upgrade Liquid Glass tokens and utilities (`.surface-glass`, `.alert-glass`, popover/dialog/menu/command surfaces) in `apps/web/src/index.css` across all themes with vibrant saturation, layered directional luminance tinting, light/dark specular rim highlights, ambient elevation shadows, interaction-driven tactile transitions (zero idle GPU repaints), and `prefers-reduced-transparency` / `prefers-reduced-motion` fallbacks.
- [x] 3.3 Refine floating control primitives (`apps/web/src/components/chat/ComposerSurface.tsx`, `apps/web/src/components/ui/button.tsx` glass variant, and concentric radii on floating pills/popovers/dialogs) in compliance with `shadcn/no-restyle` and React Compiler rules.

## 4. Mobile Wallpaper Clarity & Expanded GlassSurface

- [x] 4.1 Lower the scrim floor in `apps/mobile/src/features/wallpaper/wallpaperSurface.ts` (`0.15`–`0.75`) and update `apps/mobile/src/features/wallpaper/wallpaperSurface.test.ts`.
- [x] 4.2 Refine `apps/mobile/src/components/ui/GlassSurface.tsx` specular rim/fallback styling and expand `GlassSurface` usage across mobile floating controls, overlays, toolbars, and action bars without making native opaque views translucent.

## 5. Translations, Integration & Verification

- [x] 5.1 Add/update translations for new settings and gallery copy in `apps/web/src/i18n/translations/` (and `apps/mobile/src/i18n/translations/` if mobile copy changes) and run `vp run i18n:check`.
- [x] 5.2 Run targeted unit/browser tests and `vp run check:changed`, then delegate an independent review of the combined changes.
