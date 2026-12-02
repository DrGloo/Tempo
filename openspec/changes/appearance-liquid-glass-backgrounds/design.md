## Context

Following PR #9 (`appearance-video-backgrounds`), Tempo supports MP4/WebM, GIF/APNG/WebP, and static theme backgrounds on web/desktop, plus a device-local wallpaper layer on mobile. However, two structural issues limit visual quality:

1. **Background visibility and motion are suppressed by default.** In `apps/web/src/index.css`, `[data-slot="sidebar-inset"]` and `[data-slot="sidebar-inner"]` paint `color-mix(in srgb, var(--background) var(--glass-opacity), transparent)` at 80% opacity on top of `--theme-background-backdrop`, which doubles `--glass-blur` (24 px light / 32 px dark) and applies `brightness(0.6)` (dark) or `brightness(1.2) contrast(0.7)` (light). Simultaneously, `apps/web/src/themeBackground.ts` pauses playback whenever `window` loses focus (`!document.hasFocus()`), freezing animation on multi-window setups. On mobile, `wallpaperScrimOpacity` enforces a 40%–80% floor.
2. **Flat glassmorphism instead of Liquid Glass.** `.surface-glass` and floating controls on web/desktop use a single `backdrop-filter: blur(...) saturate(...)` with an 80% opaque background fill. Mobile already ships native iOS 26 `GlassView` via `expo-glass-effect` in `apps/mobile/src/components/ui/GlassSurface.tsx`, but uses it in only a handful of components.

## Goals / Non-Goals

**Goals:**

- Let custom and animated backgrounds show through clearly on web, desktop, and mobile while keeping conversation text legible.
- Keep animated backgrounds playing while Tempo is visible on screen (pausing when hidden/minimized or under reduced motion), with an opt-in **Pause when unfocused** setting for users who want focus-gated pausing.
- Provide live animated previews in the background gallery (on hover/focus) and theme editor thumbnail.
- Establish a unified **Liquid Glass** design language across **all themes** on web, desktop, and mobile: open content canvas vs. luminous floating control layer, specular rim highlights, elevated ambient depth, concentric corner radii, interaction-driven tactile motion, and clean accessibility fallbacks.
- Preserve zero idle GPU repaints for glass surfaces.

**Non-Goals:**

- Continuously repainting WebGL/canvas shaders or ambient shimmer loops on glass chrome (strictly violates Tempo's performance rule).
- Applying heavy glass to every inline message card or list row (violates Liquid Glass hierarchy).
- Changing server-side media storage, upload caps, or published video caching.
- Making native OS views on mobile (composer input, native terminal, settings sheets) transparent where React Native cannot host the wallpaper behind them.

## Decisions

### 1. Decouple canvas veil from floating control glass

**Choice:** Remove the `var(--glass-opacity)` opaque background tint and forced `brightness(0.6)` / `contrast(0.7)` filter from `[data-slot="sidebar-inset"]` when `[data-theme-background]` is active. Instead:

- The conversation canvas (`sidebar-inset`) uses **Background dim** (`--theme-background-dim`, applied cleanly via `html[data-theme-background]::after`) and **Background blur** (`--theme-background-blur`, scaled against a clean 0–20 px range rather than `2 * --glass-blur`) as its sole veil controls.
- Default `backgroundBlur` is lowered from `100` to `25` (producing a crisp ~5 px soft focus by default, or `0` for razor-sharp wallpapers) and default `backgroundDim` is `15` (a gentle readability tint that lets colors and motion read vividly without crushing brightness).
- `[data-slot="sidebar-inner"]` and floating controls (composer, header bar, popovers, dialogs, command palette, glass buttons, alerts) remain on the Liquid Glass control layer controlled by `--glass-opacity` (whose floor is lowered from `40` to `25` so users can tune glass clarity further if desired).

**Why:** Coupling the entire viewport canvas to `--glass-opacity` forced an impossible trade-off between seeing a wallpaper and reading menus/composer. Separating canvas veil from floating control glass directly mirrors Apple's Liquid Glass separation of **Content Layer** and **Control Layer**.

**Alternatives considered:** Adding a separate "Canvas opacity" slider. Rejected to avoid control bloat—`backgroundDim` and `backgroundBlur` already exist and express the exact user intent once the redundant `sidebar-inset` blanket is removed.

### 2. Pause when hidden by default + optional "Pause when unfocused"

**Choice:** Add `backgroundPauseOnBlur: boolean` (default `false`) to `packages/contracts/src/settings.ts` and `ClientSettings`. In `apps/web/src/themeBackground.ts`, `pauseConditionsActive()` checks:

- `prefersReducedMotion`
- `documentHidden` (`document.hidden`)
- `backgroundPauseOnBlur && !windowInUse`

Expose **Pause when unfocused** in Settings → Appearance → Background (with reset action, settings search entry, and restore-defaults coverage). Update `AGENTS.md` to reflect this maintainer-approved policy.

**Why:** Developers frequently keep Tempo visible beside an editor or on a second monitor. Freezing the background on every `window.blur` made animated backgrounds appear broken. Pausing on `document.hidden` (tab switched, window minimized, or occluded) still prevents off-screen GPU work, while the opt-in toggle preserves strict focus-pausing for battery-conscious users.

### 3. Liquid Glass material architecture on Web & Desktop (all themes)

**Choice:** Upgrade `.surface-glass`, `.alert-glass`, popover/menu/dialog/command surfaces, and `ComposerSurface` in `apps/web/src/index.css` and `apps/web/src/components/ui/*` with a cohesive set of Liquid Glass CSS custom properties active across **all themes** (whether or not a wallpaper is set):

- **Optical base:** Higher vibrancy saturation (`--glass-saturation: 1.5` light / `1.4` dark), adaptive blur (`--glass-blur: 16px` light / `20px` dark), and layered gradient tint (`linear-gradient(135deg, ...)` subtle top-down luminance shift) rather than a flat single-color mix.
- **Specular rim highlights:** Inset top/edge luminous hairline (`--glass-specular-highlight`, `--glass-edge-border`) tuned for `@variant light` (crisp white top sheen + subtle dark outer hairline) and `@variant dark` (delicate translucent white rim + subtle inner glow).
- **Elevation depth:** Layered ambient + contact shadow tokens (`--shadow-liquid-glass`, `--shadow-liquid-glass-elevated`) so floating chrome lifts cleanly off the canvas without harsh opaque 1px boxes.
- **Concentric geometry:** Align nested radii (`rounded-2xl` outer containers with `rounded-xl` / `rounded-full` inner controls spaced by matching padding) across composer, popovers, command palette, and sidebar controls.
- **Interaction-driven tactile transitions:** Smooth spring-like CSS transitions (`cubic-bezier(0.32, 0.72, 0, 1)`) on hover/press/open states for glass pills, buttons, and floating surfaces. Zero continuous `@keyframes` on glass chrome.
- **Accessibility & high-contrast fallbacks:** Under `@media (prefers-reduced-transparency: reduce)` or when `glassOpacity === 100`, collapse to clean solid surfaces while keeping crisp borders and elevation. Under `@media (prefers-reduced-motion: reduce)`, disable tactile scale/morph transitions.

**Why:** Pure CSS layered gradients + inset specular highlights + tuned `backdrop-filter` deliver unmistakable Liquid Glass depth and optical polish across Chromium, Electron, Safari, and Firefox at near-zero runtime cost and without breaking `shadcn/no-restyle` or React Compiler rules.

### 4. Live previews in gallery and theme editor

**Choice:**

- In `ThemeBackgroundGalleryDialog.tsx`, keep posters as the default resting state, and mount/play a muted looping `<video>` for the single card currently hovered or focused (unless `prefers-reduced-motion` is active). Unmount immediately on pointer leave/blur so at most one lightweight preview decodes at a time.
- In `ThemeBackgroundSection.tsx`, when the selected/active background is a video and `animateBackgrounds` is enabled (and reduced motion is off), render a live muted `<video>` inside the thumbnail preview box rather than only the static poster URL.

**Why:** Zero idle overhead while giving immediate, high-craft feedback when browsing or uploading animated backgrounds.

### 5. Mobile scrim clarity & expanded `GlassSurface` adoption

**Choice:**

- Lower `wallpaperScrimOpacity(dim)` in `apps/mobile/src/features/wallpaper/wallpaperSurface.ts` from `0.4 + (clamped / 80) * 0.4` to `0.15 + (clamped / 80) * 0.6` (15% floor to 75% ceiling), keeping default dim comfortable while allowing clear wallpaper visibility at low dim values.
- Audit and expand `GlassSurface` (`apps/mobile/src/components/ui/GlassSurface.tsx`) across mobile's floating controls and overlays—such as floating action/navigation pills, message/thread action bars, banners/toasts, and floating workspace controls—while refining its specular border/highlight styling on both iOS (`GlassView` + fallback) and Android (`GlassBackdrop` fallback).

**Why:** Mobile already has the native `expo-glass-effect` primitive; extending it consistently across floating controls unifies Tempo's Liquid Glass identity across all three surfaces.

## Risks / Trade-offs

- **[Risk] Bright or busy custom wallpapers reducing text readability when blur/dim are low** → Mitigation: Default `backgroundDim` to `15%` and `backgroundBlur` to `25%`, keep message surfaces / code blocks subtly backed for contrast, and keep the Background dim slider (0–80%) right beside Background blur.
- **[Risk] GPU overhead of multiple `backdrop-filter` surfaces over a playing 1080p video** → Mitigation: Apply Liquid Glass strictly to floating chrome (sidebar, composer, header pills, active popovers/dialogs)—never to every message row in a long virtualized list. Verify frame times in the real web client.
- **[Risk] Existing users who relied on focus-pausing for battery life** → Mitigation: Provide the explicit **Pause when unfocused** toggle right under **Animate backgrounds**, and always pause when `document.hidden` is true or `prefers-reduced-motion` is enabled.
- **[Risk] `shadcn/no-restyle` and React Compiler lint rules in `apps/web`** → Mitigation: Put shared Liquid Glass styles in `index.css` utilities / `components/ui` variants rather than ad-hoc `className` overrides at call sites, and run `vp run check:changed` before finishing.

## Migration Plan

- `backgroundPauseOnBlur` decodes with default `false` for existing settings files.
- Existing users who never customized `backgroundBlur` or `backgroundDim` receive the clearer defaults (`25%` blur, `15%` dim); users who already saved custom values keep them.
- Rollback is non-destructive: reverting the CSS tokens and settings schema restores previous appearance without touching stored wallpapers or IndexedDB caches.
