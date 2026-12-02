## 1. Contracts and server (GIF)

- [x] 1.1 Add `image/gif` to `THEME_BACKGROUND_MIME_TYPES` and `gif` (last in precedence) to the server `THEME_BACKGROUND_EXTENSIONS`
- [x] 1.2 Extend the upload MIME-to-extension map and magic-byte check for `GIF87a` / `GIF89a`
- [x] 1.3 Confirm the `environment-theme-background` asset route serves `.gif` as `image/gif`; fix it if not
- [x] 1.4 Add server tests: GIF upload, GIF replacing another extension and the reverse, content mismatch refused, `.gif` beside a theme file is published with a revision

## 2. Setting

- [x] 2.1 Add `animateBackgrounds` (boolean, default false) to `ClientSettingsSchema` and `ClientSettingsPatch` beside `glassOpacity`; confirm stored settings without the key decode to off
- [x] 2.2 Add the Animate backgrounds switch row with reset action to `AppearanceSettingsPanel`, directly under Glass opacity
- [x] 2.3 Add the settings-search entry ("animate", "animated background", "motion", "gif") and extend the settings search test
- [x] 2.4 Pass the setting from the settings effect in `appInit.tsx` to `themeBackground.ts`

## 3. Still frame and play state

- [x] 3.1 Create `themeBackgroundStill.ts` with header-based animation detection (PNG chunk walk for `acTL` before `IDAT`, WebP `VP8X` animation bit, every GIF) and unit tests on fixture bytes, including a PNG with a large chunk before `acTL`
- [x] 3.2 Add still-frame generation (first frame, size-capped canvas, `null` on decode failure) with a browser test using a real animated image
- [x] 3.3 Have the custom store produce `{ fileUrl, stillUrl }` on read and commit and revoke both together, including for changes announced by another tab
- [x] 3.4 Produce the same shape for published images in `applyThemeBackground` and for drafts in `previewThemeBackground` (which takes the image blob instead of a URL)
- [x] 3.5 Derive the play state in `themeBackground.ts` from the setting, `prefers-reduced-motion`, document visibility, and window in use (`document.hasFocus()` or an `iframe`/`webview` active element); re-run `show()` when it changes
- [x] 3.6 Decode the next URL before swapping so the switch between still and file does not flash an empty frame
- [x] 3.7 Set `data-theme-background-animated` on the root only while playing
- [x] 3.8 Show no image, never the animated file, when a still cannot be produced while not playing
- [x] 3.9 Make the editor thumbnail in `ThemeBackgroundSection` use the same derived URL
- [x] 3.10 Accept GIF in client validation, both file pickers, and the hint and error copy
- [x] 3.11 Add unit tests: off shows still, on plays, each pause condition and resume, focus inside an iframe keeps playing, static image untouched, still failure shows nothing, setting toggled live, replaced image revokes both URLs
- [x] 3.12 Extend the theme editor browser tests: GIF accepted, thumbnail is still while the setting is off

## 4. Copy, docs, and agent text

- [x] 4.1 Add web i18n strings for the switch, its description, search terms, and the updated format copy; translate every locale and run `vp run i18n:generate` and `vp run i18n:check`
- [x] 4.2 Update `docs/user/appearance.md`: GIF, the switch, when playback pauses, and that existing animated images are still until it is turned on
- [x] 4.3 Update `THEME_GUIDE` for GIF and the user-controlled switch, update the quoted rule in the theme background eval case, and run the eval with `--dry-run`
- [x] 4.4 Amend the "no continuously repainting animations" line in `AGENTS.md` to name this opt-in, auto-pausing exception

## 5. Verification

- [ ] 5.1 Run targeted server and web tests, package typechecks, and `vp run check:changed`
  - Targeted web tests (89) and web typecheck passed, and the server GIF tests passed when written. `vp run check:changed` cannot go green in this checkout until the unrelated `provider-grok-build` rename in progress here is installed; re-run it then.
  - Carried into `appearance-video-backgrounds` section 10 (task 10.1).
- [ ] 5.2 Verify in the web app: animated WebP, APNG and GIF on a custom theme and a published theme; switch off and on; blur the window; hide the tab; OS reduced motion; no flash on swap
  - Done in the web app: GIF, APNG and animated WebP on a custom theme; WebP and an uploaded GIF on a published theme; switch off and on; window blur and focus; no empty frame on swap; editor thumbnail still when off. Not exercised in the app (unit tests only): hidden tab and OS reduced motion.
  - Carried into `appearance-video-backgrounds` section 10 (task 10.2).
- [x] 5.3 Measure frame times with the wallpaper chrome's backdrop filters on and off per design decision 6, record the numbers, and add the fallback rule if the threshold is crossed
  - Chrome 120 Hz, Apple M4 Max, 1440×813 at 2×, 1280×800 8-frame GIF, three 5 s runs each: p95 8.9 / 9.2 / 9.3 ms with filters on, 9.2 / 9.2 / 9.2 ms off. Ratio about 1.0 and under 20 ms, so no fallback was added. Measured on a stand-in page with the same wallpaper and filter values because the dev server could not start at the time; repeat in the app on slower hardware before relying on it.
- [ ] 5.4 Verify focus behaviour in the desktop shell, including focus inside the embedded browser panel
  - Carried into `appearance-video-backgrounds` section 10 (task 10.4).
- [ ] 5.5 Maintainer: run the theme background eval live (needs `ANTHROPIC_API_KEY` in the repo root `.env`)
  - Carried into `appearance-video-backgrounds` section 10 (task 10.8).
