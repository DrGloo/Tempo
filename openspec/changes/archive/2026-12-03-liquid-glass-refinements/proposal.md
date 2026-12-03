## Why

A review of `appearance-liquid-glass-backgrounds` found that the Liquid Glass refresh made conversation text hard to read on light themes over dark wallpapers. It also stopped custom themes from styling the composer outline, made Android floating controls see-through without blur, and copied the same three fallback blocks into six CSS utilities. These need fixing before more features build on the material.

## What Changes

- **Token-driven glass levels (web/desktop).** Glass utilities read shared tokens (`--glass-opacity`, `--glass-blur`, `--glass-tint-sheen`, `--glass-specular-top`, `--glass-specular-edge`). The no-backdrop-filter, `prefers-reduced-transparency`, and Glass-opacity-100% fallbacks switch those tokens once at the root instead of being repeated in every utility.
- **Reading veil.** With a theme background active, the conversation area paints a soft, static band of the theme background colour behind the centred chat column, fading out toward the edges. Text stays readable on any wallpaper while the edges stay vivid. It does not animate and adds no backdrop-filter.
- **Composer outline follows the theme again.** Restore the per-theme composer outline and highlight overrides (`--app-theme-toolbar-border`, `--app-theme-input`, `tempo-chat`) that the refresh removed.
- **Shadow fixes.** Tooltips get a light shadow instead of the dialog-level elevated shadow. The floating sidebar keeps its elevation shadow when a wallpaper is active.
- **Canvas blur off at 0%.** Background blur 0% removes the canvas `backdrop-filter` entirely instead of painting `blur(0px)`.
- **Simpler thumbnail preview.** The theme editor thumbnail plays the video already loaded as the background (the editor previews the draft there). Drop the duplicate draft object URL.
- **Mobile fallback.** Android (no blur) uses an opaque glass fill again. The fallback border uses theme tokens instead of hardcoded `rgba` colours, and the sheen only draws where there's blur.
- **Docs.** Fix `docs/user/appearance.md`, which still says Glass opacity reveals the wallpaper behind the conversation.

## Capabilities

### New Capabilities

<!-- none -->

### Modified Capabilities

- `liquid-glass-surfaces`: adds requirements for a single token-driven fallback, theme-authored composer outlines, shadows matched to elevation, and an opaque Android fallback.
- `background-clarity-and-preview`: adds the reading veil requirement, removes the canvas blur at 0%, and makes the editor thumbnail use the active background video.

## Impact

- `apps/web/src/index.css` (glass utilities, root fallback rule, theme-background canvas and veil rules)
- `apps/web/src/components/chat/ComposerSurface.tsx`, `apps/web/src/components/ui/popover.tsx`
- `apps/web/src/appInit.tsx` (canvas blur `none` at 0%)
- `apps/web/src/components/settings/ThemeBackgroundSection.tsx`
- `apps/mobile/src/components/ui/GlassBackdrop.tsx`, `apps/mobile/src/components/ui/GlassSurface.tsx`
- `docs/user/appearance.md`
- No contract, setting, or wire changes.
