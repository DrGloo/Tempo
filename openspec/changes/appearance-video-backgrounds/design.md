## Context

`appearance-animated-backgrounds` (25/29 tasks, verification open) plays animated images behind the app. `apps/web/src/themeBackground.ts` holds `{ fileUrl, stillUrl }` for the active theme's image, derives a play state, and points `--theme-background-image` at one of the two URLs. `index.css` paints that variable on a fixed `body::before` layer, and the sidebar and main column sit over it with `--theme-background-backdrop`, a blur of twice `--glass-blur` plus brightness and contrast adjustments.

What makes it flat, and what is true in the code today:

| Weakness               | Current state                                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Motion is hidden       | Blur strength is hard-coded; only Glass opacity is adjustable.                                                                                                                                    |
| Formats look cheap     | `THEME_BACKGROUND_MIME_TYPES` is JPEG, PNG, WebP, GIF, capped at 16 MB.                                                                                                                           |
| Loop restarts          | A CSS background cannot be paused, so pausing swaps to a first-frame still.                                                                                                                       |
| Nothing out of the box | No bundled backgrounds.                                                                                                                                                                           |
| No controls            | One boolean, `animateBackgrounds`.                                                                                                                                                                |
| Stills and mobile      | Static images never move. Mobile has five fixed themes, no custom or environment themes, and no wallpaper at all; its composer, terminal and navigation stack are native views that paint opaque. |

Facts that shape the design:

- The asset route (`apps/server/src/http.ts`) already sets `Accept-Ranges` and serves byte ranges, and marks `video/*` responses `no-store`.
- The upload route already streams the request body to disk (`storeThemeBackgroundUpload`).
- `findThemeBackground` and the upload input both use the single `THEME_BACKGROUND_MAX_BYTES`.
- `fetchPublishedThemeBackgroundBlob` downloads the whole file on every launch and rejects non-image blobs. There is no client cache for published backgrounds.
- Mobile already ships `expo-video`, `expo-image`, `expo-image-picker` and `expo-file-system`, and stores appearance choices in `AppearancePreferencesProvider`, not in `ClientSettingsSchema`.
- `AGENTS.md` already carries the opt-in exception for an animated theme background.

Decisions made with the maintainer: video is the direction; all six weaknesses are in scope; mobile wallpaper is a device-local pick shown behind home and thread only; built-in loops are rendered first-party and approved by the maintainer; the old change's open verification folds into this one.

## Goals / Non-Goals

**Goals:**

- A video background that looks good, pauses and resumes in place, and costs nothing while the switch is off.
- The user can decide how much of the wallpaper shows through.
- Animation works the moment the switch is on, without hunting for a file.
- Mobile has a wallpaper that moves under the same kind of rules.
- Static backgrounds and the default look are unchanged for users who touch nothing.

**Non-Goals:**

- Audio. Background video is always muted and never takes the audio session.
- Transcoding, trimming, or re-encoding on the client or the server.
- Generative or shader backgrounds.
- Environment themes, custom themes, or published backgrounds on mobile.
- Making mobile's native views (composer, terminal, settings, sheets) translucent.
- Per-theme playback settings, or any of the new settings on a published theme.
- Real pause for animated images through `ImageDecoder`.
- Agent-settable display settings, command-palette actions, or keybindings; these are set-once preferences.
- Pausing on battery power on web and desktop.

## Decisions

### 1. Three background kinds, one shape

**Choice:** `themeBackgroundStill.ts` classifies a blob as `static`, `animated-image`, or `video` and every source (custom store, published fetch, editor draft) produces `{ kind, fileUrl, stillUrl }`. Video is detected from content, like animated images: an `ftyp` box at byte 4 for MP4, the EBML magic `1A 45 DF A3` for WebM. For video, `stillUrl` is a poster captured from the first decodable frame (seek a detached `<video>`, draw to the same size-capped canvas the image path uses).

**Why:** The existing module already owns "what is this file and what is its still". One more kind keeps `show()` the single place that decides what is on screen.

**Alternatives considered:** Trusting the MIME type: published blobs and files saved beside a theme arrive with unreliable types, the reason the image path already reads headers.

### 2. A video element behind the app, the variable keeps the poster

**Choice:** `themeBackground.ts` mounts one `<video data-theme-background-video muted loop playsinline disablepictureinpicture>` as the first child of `body`, fixed, `inset: 0`, `object-fit: cover`, `z-index: -1`, `pointer-events: none`, `aria-hidden`. It exists only while the active background is a video **and** the Animate switch is on; otherwise there is no element and no decode. `--theme-background-image` always holds the poster, so the `body::before` layer shows the poster until the first video frame is ready and whenever animation is off.

Pausing is `video.pause()`, resuming is `video.play()`, so the frame holds and continues. Playback speed sets `playbackRate`.

Theme CSS that places `var(--theme-background-image)` itself gets the poster only: the video layer follows the same gate as the default rule (`data-theme-background`), because Tempo cannot know where that CSS wants the image. A theme can opt in by styling `[data-theme-background-video]` in its own CSS; when the theme CSS mentions that selector the element is mounted and left for the theme to place.

**Why:** A real media element is the only way to pause in place, it is hardware-decoded, and keeping the variable on the poster means every existing consumer (theme CSS, the editor thumbnail, the default layer) keeps working without knowing about video.

**Alternatives considered:** `ImageDecoder` to a canvas for all animated formats: not available everywhere and still needs the extra layer. CSS `image-set`/`element()`: no video support. Always showing the video even when theme CSS places the image: would paint two copies in different places.

### 3. Video types and a per-kind size cap

**Choice:** Add `video/mp4` and `video/webm` to `THEME_BACKGROUND_MIME_TYPES`, with `THEME_BACKGROUND_VIDEO_MAX_BYTES = 64 MB` beside the unchanged 16 MB image cap. One contract helper, `themeBackgroundMaxBytes(mimeType)`, is used by the upload input check, client validation, and the copy. On the server, `mp4` and `webm` go last in `THEME_BACKGROUND_EXTENSIONS`, `findThemeBackground` picks the cap from the extension, and the upload's content check gains the two signatures from decision 1.

**Why:** Sixteen megabytes is about ten seconds of good 1080p; 64 MB allows a long, clean loop and is still a single bounded download. Images have no reason to grow.

**Alternatives considered:** No cap for video: an accidental 2 GB file would be served to every client. Rejecting by duration or resolution: needs a media parser on the server.

### 4. Cache published videos per revision

**Choice:** The published path keeps fetching the whole file as a blob (signed asset URLs expire, and a looping `<video>` re-requests ranges long after). For video, the blob and its poster are stored in a new object store in the existing `tempo:theme-backgrounds` IndexedDB database, keyed by environment, theme id and revision. A lookup hits the cache first; a new revision replaces the entry; entries for themes no longer published are dropped when the theme list changes. The download starts only when it is needed for display, and is not repeated while the cached revision matches.

Images keep today's behaviour; they are small and adding them to the cache is not this change's job.

**Why:** Tempo is remote-ready; a 64 MB download on every launch over Tailscale is the "too much data" regression this repo warns about. Keying on the server's revision makes invalidation exact.

**Alternatives considered:** Streaming from the signed URL: breaks when the URL expires mid-session. HTTP caching: the asset route deliberately marks media `no-store`.

### 5. Crossfade the image swap

**Choice:** For default placement, the wallpaper layer gains a second pseudo-element. On a change between still and animated URL, the incoming image is painted on the hidden layer and a 200 ms opacity transition swaps them. The transition is one-shot and skipped under reduced motion. Theme CSS that places the variable itself keeps the hard swap.

**Why:** The restart on resume stays (accepted in the original design), but a fade hides the cut, which is what reads as broken.

### 6. Drift for static images

**Choice:** A client setting `backgroundStillMotion: "none" | "drift"`, default `none`. When it is `drift`, the active background is static, placement is default, and the play state from the original design is "playing", the wallpaper layer runs a slow scale-and-pan keyframe animation (transform only, about a minute per cycle, alternating). Pause conditions set `animation-play-state: paused`, so it holds in place. The root carries `data-theme-background-animated` while it runs, the same as a playing image or video.

**Why:** It gives still wallpapers life with no new assets and no decode cost, and transform-only animation of one fixed layer is the cheapest motion available. It falls under the existing opt-in exception because it is gated by the same switch and the same pause rules.

**Alternatives considered:** Turning drift on automatically with the Animate switch: surprises someone who enabled the switch for one GIF.

### 7. Background controls

**Choice:** Three more client settings beside `glassOpacity` and `animateBackgrounds`, in a new "Background" group in `AppearanceSettingsPanel`:

| Setting                   | Range           | Default | Effect                                                                                         |
| ------------------------- | --------------- | ------- | ---------------------------------------------------------------------------------------------- |
| `backgroundBlur`          | 0–100 %         | 100     | Scales the blur term of `--theme-background-backdrop`; the brightness and contrast terms stay. |
| `backgroundDim`           | 0–80 %          | 0       | A flat overlay of the theme's background colour on the wallpaper layer.                        |
| `backgroundPlaybackSpeed` | 0.5×, 0.75×, 1× | 1×      | `playbackRate` of a video background.                                                          |

The settings effect in `appInit.tsx` pushes blur and dim onto the root as custom properties, like Glass opacity, and passes speed and still motion to `themeBackground.ts`. Each row has a reset action and a settings-search entry, and joins the existing "restore defaults" list in `SettingsPanels.tsx`. Blur and dim apply to every wallpaper, static included.

**Why:** Blur is what hides the motion, so the user needs to own it; defaults that reproduce today's pixels mean nobody's setup changes on upgrade. Dim is the counterweight that keeps text readable when blur is low.

**Alternatives considered:** Dropping blur automatically while a background plays: changes the look of the whole app on focus and blur events. A free-form speed slider: three steps cover "calmer" without a control nobody tunes.

### 8. Built-in gallery

**Choice:** Four to six seamless abstract loops (H.264 MP4, 1920×1080, 30 fps, 8–12 s, about 1 MB each), rendered by a script committed under `scripts/` so they can be regenerated, with the output committed once the maintainer approves the look. They live in one shared assets directory with a small manifest (id, translated name, file, poster) and are served as static files by web and desktop and bundled by Metro on mobile. H.264 is the one codec that plays in Chromium, Electron, Safari, iOS and Android.

The gallery opens from a "Gallery" button beside "Choose" in `ThemeBackgroundSection` and from the published theme card's background menu. Picking a loop fetches the asset and hands it to the same draft or upload path as a picked file; nothing else in the pipeline knows it was built in. Thumbnails are the posters; no loop plays inside the gallery.

When a user picks any animated background (gallery or file) while Animate backgrounds is off, the section shows a one-line note with a "Turn on" action.

**Why:** Reusing the file path means the gallery adds a picker and assets, not a second kind of background. Built-in themes still cannot carry a background without duplicating first; that rule is unchanged.

**Alternatives considered:** Downloading loops on demand: Tempo does not call home. A gallery that attaches to built-in themes directly: needs a background model that is not tied to a theme, which web does not have.

### 9. Mobile wallpaper

**Choice:** A device-local wallpaper that belongs to the device, not to a theme.

- **Preference:** `AppearancePreferencesProvider` gains `wallpaper` (`none`, a stored file, or a gallery id), `wallpaperAnimate` (default off), and `wallpaperDim` (default chosen in the visual pass). A picked file is copied into the app's document directory with `expo-file-system`; replacing or removing the wallpaper deletes the old copy.
- **Picker:** a new Wallpaper section in mobile Appearance with Choose photo or video (`expo-image-picker`, already used by the composer), Gallery, Remove, the Animate switch, and the Dim slider. Video is limited to the same 64 MB.
- **Layer:** one `WallpaperLayer` component, mounted behind the home list and behind the conversation; on wide layouts a single layer sits behind the workspace so the list and thread panes share it. `expo-image` draws photos and animated images (its `autoplay` and start/stop controls give a real pause); `expo-video` draws video, muted, looping, with audio mixing set so it never interrupts the user's audio. Above it sits a scrim of the theme's canvas colour at the Dim opacity. Row, bubble and screen backgrounds on those two screens become translucent only while a wallpaper is set.
- **Play state:** playing requires the Animate switch, no OS Reduce Motion, the app in the foreground, the screen focused in navigation, and Low Power Mode off (`expo-battery`, a new native dependency). Otherwise the layer shows the still or the paused frame.
- **Not shown:** settings, sheets, the terminal, the composer and any other native view stay opaque. There is no blur on mobile.

**Why:** Mobile has no theme that could own a background, so tying the wallpaper to the device is the smallest model that works. Home and thread are where the user spends time, and both are React Native views that can go translucent without touching Swift or Kotlin.

**Alternatives considered:** Following the connected environment's published background: needs environment themes on mobile first. Whole-app wallpaper: native module changes on both platforms for little visible gain. Skipping Low Power Mode: a looping video is exactly what that mode exists to stop.

### 10. Retire the earlier change first

**Choice:** Before implementation, mark the four open verification tasks in `appearance-animated-backgrounds` as carried into this change, then archive `appearance-theme-background-images` and `appearance-animated-backgrounds` so their specs land in `openspec/specs/`. This change's delta for `animated-theme-backgrounds` then applies to a real main spec.

**Why:** This change rewrites the pause and layer code those tasks verify; verifying twice is waste, and a delta needs a base.

### 11. Surfaces

- **Entry points:** Settings → Appearance (Background group) and settings search; the theme editor and published theme cards for the gallery. No command-palette action or keybinding.
- **Clients:** web and desktop share the web code; desktop needs a check that Electron plays H.264 and that focus pause still works with a video. Mobile gets its own implementation (decision 9).
- **Providers:** not applicable.
- **Agents:** `THEME_GUIDE` gains the video types, the 64 MB cap, and the poster-only rule for theme CSS. Display settings stay user-only.
- **Contracts:** types, caps and settings in `packages/contracts`.
- **Reverse states:** every setting has a reset; a wallpaper or background can be replaced and removed on every client; the "Turn on" note can be ignored and the switch turned off again.
- **Connection modes:** uploads and downloads use the existing signed routes; the per-revision cache is what makes video acceptable over LAN, Tailscale and SSH. Mobile wallpaper is local and works offline.
- **Languages:** new web and mobile strings translated in every locale, including gallery loop names.
- **Docs:** `docs/user/appearance.md` (video, controls, gallery, mobile wallpaper) and a short note in the mobile layout doc on which screens go translucent and why native views do not.

## Risks / Trade-offs

- **[Risk] Backdrop filters re-run on every video frame** → Opt-in and auto-pausing as before; blur is now adjustable; measure p95 frame time in the real app with a 1080p loop at blur 100 and blur 0, and apply the original threshold (over 1.5× or over 20 ms ships the no-blur-while-playing fallback).
- **[Risk] A codec the client cannot play (WebM on Safari, HEVC in an MP4)** → On a playback error, keep the poster and show nothing else; the editor reports "this device cannot play this video" at pick time by trying to decode a frame.
- **[Risk] Poster capture fails** → Same rule as a failed still: show no background rather than something uncontrolled; the video still plays when animation is on.
- **[Risk] A 64 MB published video on a slow link** → Downloaded once per revision, only when it is needed for display, abortable on theme change; the poster-less state is the plain theme, not a spinner.
- **[Risk] IndexedDB quota** → One cached video per published theme, evicted with the theme or its revision; a failed write falls back to an in-memory blob for the session.
- **[Risk] Mobile scroll performance over video** → Verified on a real phone with a long thread; the fallback is pausing while the list scrolls.
- **[Risk] Mobile readability over a bright photo** → The scrim uses the theme canvas colour with a Dim floor chosen in the visual pass.
- **[Risk] Bundled loops look generic** → The maintainer approves the set before it is committed; the generator script makes iteration cheap.
- **[Trade-off] About 6 MB added to every install** → Accepted for a feature that works without a download.
- **[Trade-off] Theme CSS that places the image gets a poster, not video** → Documented, with the `[data-theme-background-video]` opt-in.
- **[Trade-off] Animated images still restart on resume** → Softened by the crossfade; video is the answer for a seamless loop.
- **[Trade-off] `expo-battery` forces a native rebuild of the mobile app** → One small first-party module.

## Migration Plan

- Stored settings without the new keys decode to defaults that reproduce today's appearance (blur 100, dim 0, speed 1×, still motion none).
- Existing backgrounds are untouched. The IndexedDB database gains an object store through a version bump; existing custom-theme records are kept.
- Mobile users see no wallpaper until they choose one.
- Rollback: remove the video types and settings. A stored `.mp4` or `.webm` beside a theme is then ignored by the watcher like any unknown extension; cached videos are orphaned data in IndexedDB and are cleared with the store.

## Open Questions

None. Two points were settled with the maintainer:

- Background blur defaults to 100, so nobody's existing look changes on upgrade. The visual pass checks that the slider is easy to find next to the Animate switch; the default is revisited only if that pass shows motion is unreadable at 100.
- Six candidate loops are rendered; the maintainer approves them at task 7.2 and the approved ones ship, with four as the minimum for the gallery to be worth having.
