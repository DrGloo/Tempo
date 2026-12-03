## 1. Web glass tokens and fallbacks

- [x] 1.1 Replace the per-utility no-support / reduced-transparency / `data-glass-solid` blocks in `apps/web/src/index.css` (`surface-glass`, `alert-glass`, `dialog-glass`, `dropdown-glass`, `composer-glass-before`, `composer-glass-surface`, and the theme-background sidebar/inset fallbacks) with one root token override rule
- [x] 1.2 Simplify `alert-glass` border handling so the default border uses the specular edge without the `:not()` chain

## 2. Wallpaper canvas

- [x] 2.1 Add the reading veil gradient (`--theme-background-veil`, light 55% / dark 35%, 100% under reduced transparency) on `[data-workspace-area="conversation"]` while a theme background is active
- [x] 2.2 Write `--theme-background-backdrop` from `apps/web/src/appInit.tsx` (`none` at 0%, otherwise pixels), fixing the `%/%` calc that made Background blur a no-op
- [x] 2.3 Keep the floating sidebar's `--shadow-liquid-glass` in the theme-background sidebar rule

## 3. Components

- [x] 3.1 Restore per-theme composer outline/highlight overrides in `apps/web/src/components/chat/ComposerSurface.tsx`
- [x] 3.2 Give tooltip-style popovers and the glass Tooltip a light shadow (`apps/web/src/components/ui/popover.tsx`, `tooltip.tsx`)
- [x] 3.3 Remove the draft video object URL from `apps/web/src/components/settings/ThemeBackgroundSection.tsx` and use the active background video; keep `ThemeEditorPanel.browser.test.tsx` passing

## 4. Mobile

- [x] 4.1 Restore an opaque Android fill in `apps/mobile/src/components/ui/GlassBackdrop.tsx` and limit the sheen overlay to blur-capable platforms
- [x] 4.2 Use theme-token borders for the `GlassSurface` fallback in `apps/mobile/src/components/ui/GlassSurface.tsx`

## 5. Docs and verification

- [x] 5.1 Fix the Glass opacity wording in `docs/user/appearance.md`
- [x] 5.2 Run targeted tests, `vp run typecheck` in web and mobile, and `vp run check:changed`
- [x] 5.3 Check the result in a real web client (light and dark, with and without a wallpaper, and Glass opacity 100%)
- [x] 5.4 Get an independent review of the changes
