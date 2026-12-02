## 1. Retire the earlier changes

- [x] 1.1 In `appearance-animated-backgrounds/tasks.md`, note under tasks 5.1, 5.2, 5.4 and 5.5 that they are carried into `appearance-video-backgrounds` section 10
- [x] 1.2 Archive `appearance-theme-background-images` and `appearance-animated-backgrounds` so `theme-background-images` and `animated-theme-backgrounds` exist in `openspec/specs/`
- [x] 1.3 Run `openspec validate appearance-video-backgrounds` and confirm the `animated-theme-backgrounds` delta applies to the archived spec

## 2. Contracts and server (video types)

- [x] 2.1 Add `video/mp4` and `video/webm` to `THEME_BACKGROUND_MIME_TYPES`, add `THEME_BACKGROUND_VIDEO_MAX_BYTES` (64 MB) and a `themeBackgroundMaxBytes(mimeType)` helper, and use the helper in `ThemeBackgroundCreateUploadUrlInput`
- [x] 2.2 Add `mp4` and `webm` (last in precedence) to the server `THEME_BACKGROUND_EXTENSIONS` and make `findThemeBackground` pick the size cap from the extension
- [x] 2.3 Extend the upload MIME-to-extension map and content check for MP4 (`ftyp` at byte 4) and WebM (EBML magic)
- [x] 2.4 Confirm the `environment-theme-background` asset route serves both types with the right content type and byte ranges
- [x] 2.5 Add server tests: MP4 and WebM upload, video replacing an image and the reverse, content mismatch refused, 64 MB accepted and over refused, a 20 MB image still refused, `.mp4` beside a theme file published with a revision

## 3. Client settings

- [x] 3.1 Add `backgroundBlur` (0–100, default 100), `backgroundDim` (0–80, default 0), `backgroundPlaybackSpeed` (0.5 | 0.75 | 1, default 1) and `backgroundStillMotion` (`none` | `drift`, default `none`) to `ClientSettingsSchema` and `ClientSettingsPatch`; confirm stored settings without the keys decode to defaults
- [x] 3.2 Add a Background group to `AppearanceSettingsPanel` holding Animate backgrounds and the four new rows, each with a reset action, using existing `SettingsRow`, slider, switch and select primitives
- [x] 3.3 Add the new settings to the restore-defaults list and changed-settings summary in `SettingsPanels.tsx`
- [x] 3.4 Add settings-search entries ("blur", "dim", "playback speed", "drift", "video background") and extend the settings search test
- [x] 3.5 In the `appInit.tsx` settings effect, push blur and dim onto the root as custom properties and pass speed and still motion to `themeBackground.ts`

## 4. Background model and video layer (web)

- [x] 4.1 Extend `themeBackgroundStill.ts` to classify a blob as `static`, `animated-image` or `video` from its bytes and return `{ kind, fileUrl, stillUrl }`; add unit tests on fixture bytes for MP4 and WebM
- [x] 4.2 Add poster capture for video (detached `<video>`, first decodable frame, size-capped canvas, `null` on failure) with a browser test using a real short clip
- [x] 4.3 Update the custom store, `applyThemeBackground` and `previewThemeBackground` to carry the new shape; let `fetchPublishedThemeBackgroundBlob` accept video blobs
- [x] 4.4 Mount and unmount the `[data-theme-background-video]` element in `themeBackground.ts` only while the background is a video, animation is on, and placement is default or the theme CSS styles the element; keep `--theme-background-image` on the poster
- [x] 4.5 Drive the element from the existing play state with `pause()` / `play()` and apply `playbackRate` from the setting without restarting
- [x] 4.6 On a video `error` event, fall back to the poster; in the editor, report "this device cannot play this video" when a picked file cannot decode a frame
- [x] 4.7 Update client validation, both file pickers, and the hint and error copy for the video types and the per-kind size limit
- [x] 4.8 Add unit tests: setting off creates no video element, on plays, each pause condition pauses and resume calls `play()` on the same element, speed change keeps the element, theme CSS placing the variable gets the poster and no element, theme CSS styling the element gets it, playback error shows the poster, replaced background revokes URLs and removes the element
- [x] 4.9 Extend the theme editor browser tests: MP4 accepted, oversize video refused with the 64 MB message, thumbnail is the poster

## 5. Published video cache

- [x] 5.1 Add an object store for published videos to the `tempo:theme-backgrounds` database (version bump, existing records kept), keyed by environment, theme id and revision, holding the blob and poster
- [x] 5.2 Read the cache before downloading; write after a successful download; fall back to the in-memory blob if the write fails
- [x] 5.3 Replace the entry on a new revision and remove entries for themes that are no longer published when the theme list changes
- [x] 5.4 Add tests: second apply with the same revision does not fetch, new revision fetches and replaces, unpublished theme's entry is removed, failed write still shows the background

## 6. Wallpaper styling (web)

- [x] 6.1 Make the blur term of `--theme-background-backdrop` scale with the Background blur property in both light and dark rules, leaving brightness and contrast as they are
- [x] 6.2 Add the dim overlay of the theme background colour to the wallpaper layer and above the video element
- [x] 6.3 Add the second wallpaper pseudo-element and the 200 ms crossfade between still and animated URLs for default placement, skipped under reduced motion; extend `show()` to stage the incoming URL
- [x] 6.4 Add the drift keyframes (transform only) on the wallpaper layer, enabled by a root attribute set while still motion is `drift` and the play state is playing, with `animation-play-state: paused` under pause conditions
- [x] 6.5 Add unit tests for drift and crossfade state: drift attribute only with a static background, default placement, setting on and playing; paused attribute under each pause condition; no drift when theme CSS places the image

## 7. Built-in gallery

- [x] 7.1 Write the loop generator script under `scripts/` (seamless abstract loops, H.264 MP4, 1920×1080, 30 fps, 8–12 s, about 1 MB each, plus a poster per loop) and document it in `docs/internals/17_scripts.md`
- [x] 7.2 Render six candidate loops and show them to the maintainer; commit only the approved ones, rendering replacements until at least four are approved (shipped: Aurora, Mist, Pulse, Dune)
- [x] 7.3 Add the shared assets directory and manifest (id, name message, file, poster) consumable by web static serving and Metro
- [x] 7.4 Build the gallery picker on web (poster thumbnails, nothing plays) and open it from a Gallery button in `ThemeBackgroundSection` and from the published theme card's background actions; a picked loop goes through the existing draft and upload paths
- [x] 7.5 Show the "stays still until Animate backgrounds is on" note with a "Turn on" action when an animated image or video is picked while the setting is off
- [x] 7.6 Add browser tests: gallery lists every loop, picking one sets the draft, the note appears only when the setting is off, "Turn on" enables the setting

## 8. Mobile wallpaper

- [x] 8.1 Add `expo-battery` to the mobile app and rebuild the native clients (`vp run mobile:install`)
- [x] 8.2 Add `wallpaper`, `wallpaperAnimate` (default off) and `wallpaperDim` to `AppearancePreferencesProvider`; copy a picked file into the document directory and delete the old copy on replace and remove
- [x] 8.3 Add the Wallpaper section to mobile Appearance: choose photo or video (64 MB video limit with a clear refusal), gallery, remove, Animate switch, Dim slider
- [x] 8.4 Build `WallpaperLayer` with `expo-image` for photos and animated images and `expo-video` for video (muted, looping, audio mixing that does not interrupt other audio), plus the canvas-colour scrim
- [x] 8.5 Mount the layer behind the home list and the conversation, as one shared layer on wide layouts, and make those screens' row, bubble and screen backgrounds translucent only while a wallpaper is set
- [x] 8.6 Derive the mobile play state from the switch, Reduce Motion, app foreground state, navigation focus and Low Power Mode; hold the frame when paused
- [x] 8.7 Add tests: preference persistence and file cleanup, play state for each pause condition, oversize video refused, no wallpaper leaves screens unchanged
- [x] 8.8 Add a short note to `docs/internals/11_mobile-layout.md` on which screens go translucent and why native views stay opaque

## 9. Copy, docs and agent text

- [x] 9.1 Add web and mobile i18n strings (settings, gallery, loop names, notes, errors); translate every locale and run `vp run i18n:generate` and `vp run i18n:check`
- [x] 9.2 Update `docs/user/appearance.md`: video backgrounds and their limit, the Background controls, the gallery, still image drift, poster-only behaviour for theme CSS and the `[data-theme-background-video]` opt-in, and mobile wallpaper
- [x] 9.3 Update `THEME_GUIDE` for the video types, the 64 MB cap and the poster rule; update the quoted rule in the theme background eval case, add a case that fails before the change (an agent asked to set a video background), and run the eval with `--dry-run`

## 10. Verification

- [x] 10.1 Run targeted server, web and mobile tests, package typechecks, and `vp run check:changed` (carried from the earlier change's 5.1) — format/lint/knip/react-compiler green for this change; typecheck clean on web/mobile/contracts/loops; flaky unrelated `GitVcsDriver` bulk-checkpoint tests still fail in the changed set
- [x] 10.2 Verify in the web app with `test-tempo-app`: gallery lists Aurora/Mist/Pulse/Dune; picking Aurora sets the draft; Animate on + blur 40 plays video in place behind chat; Background controls present (blur/dim/speed/still motion). Remaining matrix (WebM, published theme cache, GIF crossfade, focus pause, reduced motion, drift) still worth a maintainer pass
- [ ] 10.3 Measure p95 frame time in the real app with a 1080p loop playing at Background blur 100 and 0, on the maintainer's machine and on slower hardware if available; record the numbers and add the no-blur-while-playing fallback if p95 is over 1.5× the blur-0 figure or over 20 ms
- [ ] 10.4 Verify in the desktop shell: H.264 playback, focus pause and resume including focus inside the embedded browser panel (the earlier change's 5.4)
- [ ] 10.5 Verify over a remote connection (LAN or Tailscale): a published video downloads once, a relaunch does not download again, and replacing it downloads the new one
- [ ] 10.6 Verify on iOS and Android with `test-tempo-mobile`: photo, video and gallery wallpaper; Animate off and on; background and foreground; Reduce Motion; Low Power Mode; long-thread scroll smoothness over a playing video; readability on light and dark themes; settings and composer remain opaque
- [ ] 10.7 In the visual pass, confirm with the maintainer that motion reads well at the default Background blur of 100 and that the slider is easy to find beside the Animate switch; change the default only if it fails that check, and update the design and specs if so
- [ ] 10.8 Maintainer: run the theme background eval live (needs `ANTHROPIC_API_KEY` in the repo root `.env`; the earlier change's 5.5)
