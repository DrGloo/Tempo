## Why

Custom and animated theme backgrounds are currently barely visible and rarely seen moving: the main conversation canvas and sidebar are covered by an 80% opaque background fill, a doubled blur (up to 32 px in dark mode), and a forced brightness/contrast filter, while `window.blur` freezes animation the moment focus leaves Tempo on multi-window setups. At the same time, Tempo's translucent surfaces use flat glassmorphism instead of a cohesive, modern **Liquid Glass** material language where content breathes and floating controls carry optical depth.

## What Changes

- **Decoupled canvas visibility (web, desktop, mobile).** Stop painting the coupled `--glass-opacity` blanket and forced `brightness(0.6)` / `contrast(0.7)` crush across the conversation canvas (`[data-slot="sidebar-inset"]`). Wallpaper visibility is governed cleanly by the dedicated Background blur and Background dim controls with clearer defaults so custom images and motion actually show through, while local surface contrast keeps text crisp. On mobile, lower the wallpaper scrim floor (`0.15`–`0.75` instead of `0.4`–`0.8`).
- **Pause only when hidden by default + optional "Pause when unfocused" setting.** Change animated background playback on web/desktop to stay alive while Tempo is visible on screen (pausing when `document.hidden` is true or `prefers-reduced-motion` is enabled). Add an optional per-device `backgroundPauseOnBlur` ("Pause when unfocused") switch, off by default, for users who want background animation to freeze whenever another window takes focus. Update `AGENTS.md` to document this maintainer-approved policy.
- **Live animated previews.** Hovering or focusing items in the background gallery plays a lightweight muted preview instead of showing only frozen posters, and the background thumbnail in the theme editor previews animated media live when animation is enabled.
- **Liquid Glass design system across all themes (web & desktop).** Refresh Tempo's floating control and navigation layer across all themes (with or without a wallpaper): floating sidebar chrome, chat composer and context strip, header controls, popovers, menus, dialogs, command palette, alerts, and glass buttons gain layered optical translucency, vibrant saturation, specular rim highlights, ambient elevation shadows, concentric corner geometry, and interaction-driven tactile transitions—with zero idle GPU repainting and full respect for `prefers-reduced-transparency`, `prefers-reduced-motion`, and Contrast settings.
- **Expanded Liquid Glass on mobile.** Expand usage of mobile's native `GlassSurface` (`expo-glass-effect` on iOS 26+ with clean blur/tint fallback on older iOS and Android) across floating controls, overlays, toolbars, action bars, and wallpaper-backed chrome so mobile shares the same hierarchy and visual craft as web and desktop.

## Capabilities

### New Capabilities

- `liquid-glass-surfaces`: Liquid Glass visual material, hierarchy, specular rim lighting, concentric geometry, tactile transitions, accessibility fallbacks, and expanded mobile `GlassSurface` adoption across all themes.
- `background-clarity-and-preview`: Decoupled canvas veil over custom and animated backgrounds, clearer default blur/scrim tuning across web/desktop/mobile, and live previews in the background gallery and theme editor.

### Modified Capabilities

- `animated-theme-backgrounds`: Changes automatic pause on web and desktop to pause when hidden/minimized or under reduced motion by default, adding an optional per-device "Pause when unfocused" (`backgroundPauseOnBlur`, default off) setting.

## Impact

- **Contracts (`packages/contracts`)**: Add `backgroundPauseOnBlur` (boolean, default `false`) to unified client settings and tune default `backgroundBlur` (e.g., from `100` down to a clearer default such as `30` while preserving explicit user overrides).
- **Web & Desktop (`apps/web`)**: Refactor `[data-theme-background]`, `.surface-glass`, `.alert-glass`, popover/dialog/command surfaces, and `ComposerSurface` in `index.css` and UI primitives; update `themeBackground.ts`, `appInit.tsx`, `AppearanceSettingsPanel.tsx`, `SettingsPanels.tsx`, `settingsSearch.ts`, `ThemeBackgroundSection.tsx`, and `ThemeBackgroundGalleryDialog.tsx`.
- **Mobile (`apps/mobile`)**: Lower `wallpaperScrimOpacity` floor in `wallpaperSurface.ts`, refine `WallpaperLayer.tsx` / `WallpaperAppearanceSection.tsx`, and expand `GlassSurface` adoption on floating controls and navigation chrome.
- **Translations & Docs**: Update `apps/web/src/i18n/translations/*`, `apps/mobile/src/i18n/translations/*`, `docs/user/appearance.md`, and the animation pause note in `AGENTS.md`.
- **Performance**: No continuously repainting glass animations; specular/morph transitions are strictly interaction-driven. Animated backgrounds continue to pause when hidden/minimized and under `prefers-reduced-motion`.
