## Context

`appearance-liquid-glass-backgrounds` (commit `3531df6a`) added specular rims, sheen, and elevation shadows, and removed the canvas fill and brightness filter over wallpapers. Review found:

- Light themes over dark wallpapers have only 15% dim behind message text.
- Six glass utilities each repeat three identical fallback blocks.
- The composer lost its per-theme outline overrides.
- Tooltips got the dialog shadow, and the wallpaper sidebar rule drops the floating sidebar's shadow.
- `blur(0px)` still creates a full-screen backdrop layer.
- The thumbnail duplicates the draft video URL.
- The Android glass fallback became translucent without blur.

## Goals / Non-Goals

**Goals:** readable text over any wallpaper without hiding it again; one fallback switch; restore what themes control; cheaper when blur is off; correct mobile fallback.

**Non-Goals:** colour tint taken from the wallpaper, glass tokens in theme JSON, moving canvas blur onto the wallpaper layer, Android real blur, new settings. Leave the gallery's `elevation="overlay"` (z-120) as is: it matches the theme editor's own z-120 positioner, and menus and popovers (z-130) still render above it.

## Decisions

### 1. Fallback switches tokens at the root

Under `@supports not (backdrop-filter)`, `@media (prefers-reduced-transparency: reduce)`, and `html[data-glass-solid]`, set on `:root`: `--glass-opacity: 100%`, `--glass-blur: 0px`, `--glass-tint-sheen: none` (falls back to a transparent layer), and `--glass-specular-top: transparent`. Utilities then only describe the glass look. A blur of zero is the same as no filter. `!important` stays only where an existing rule already needed it to beat preflight fills.

_Alternative:_ keep the per-utility blocks. Rejected: six copies already drifted (the composer blocks differ in which properties they reset).

Note: the `data-glass-solid` attribute is set by `appInit.tsx` on the root, and inline `--glass-opacity` / `--glass-blur` on the root beat a stylesheet `:root` rule. The reduced-transparency and no-support cases therefore must override with `!important` on the custom properties, or appInit must not set inline properties in those cases. Use `!important` on the token overrides; it's local to the fallback rule and keeps appInit unchanged.

### 2. Reading veil is a static gradient on the conversation area

With a theme background active, `[data-workspace-area="conversation"]` gets a horizontal `linear-gradient` that is the theme `--background` mixed at `--theme-background-veil` inside `min(--chat-content-max-width, 100%)` centred, fading over 4rem on each side. Light 55%, dark 35%. It's a plain background with no pseudo-element, so it doesn't affect the containing block for fixed window controls. Under reduced transparency it becomes 100%.

_Alternatives:_ raise the default dim (hides the whole wallpaper again); measure the wallpaper's brightness (more machinery, and per-frame for video); a per-message background (breaks up with virtualised rows). A band in the column is the simplest model and matches the content/control layering.

### 3. Canvas blur computed in appInit

`appInit.tsx` writes `--theme-background-backdrop` directly: `none` at 0%, otherwise `blur(<0–20>px)`. Verification in the real client found that the old `calc(20px * (var(--theme-background-blur) / 100%))` computes to ~1e-43px in Chromium (`%/%` division), so Background blur never took effect. The same pattern predates this change. Computing pixels in JS removes the percentage variable entirely, and `none` at 0% avoids the full-viewport backdrop layer.

### 4. Composer outline

Restore the removed `[html[data-theme-id]_&]` and dark `tempo-chat` variable overrides for `--chat-composer-outline` and `--chat-composer-highlight`. Keep the specular tokens as the base fallback.

### 5. Shadows

Tooltip popovers add `shadow-md/5` and override the `dropdown-glass` box-shadow with an inset rim plus a light shadow. The wallpaper sidebar rule appends `var(--shadow-liquid-glass)` when the sidebar is floating; plain (non-floating) sidebars stay flat.

### 6. Thumbnail

Use `activeVideoSrc` only. Delete the draft object URL state, the cleanup effect, and its call sites.

### 7. Mobile

`GlassBackdrop` returns to alpha 1 for the theme fallback colour when it can't blur. The sheen overlay draws only where blur exists (iOS). `GlassSurface` fallback border uses the `border-border` class instead of hardcoded `rgba`.

## Risks / Trade-offs

- [The veil softens the wallpaper behind the column] → It's bounded to the column and fades out. Dim and blur still control everything else.
- [`!important` custom properties in the fallback] → Confined to one rule with a comment explaining the inline-style override.
- [Restoring theme outlines changes the composer look for custom themes back to pre-refresh] → Intended: theme authors own it.
