## Why

Animated theme backgrounds shipped as a switch that plays GIF, APNG and animated WebP files, and the result is flat: the motion sits under a doubled blur, the accepted formats look cheap, the loop restarts every time the window regains focus, nothing moves until the user finds a file of their own, there is a single on/off control, and still images and mobile get nothing. This change makes a moving background something worth turning on.

## What Changes

- **Video backgrounds.** Theme backgrounds accept MP4 and WebM (up to 64 MB; images stay at 16 MB) wherever images are accepted: the theme editor, published theme uploads, and a file saved beside a published theme. Video plays muted and looping in its own layer behind the app, and pauses and resumes in place instead of restarting.
- **Smoother image playback.** Animated images (GIF, APNG, animated WebP) still swap between the file and a still frame, but the swap crossfades instead of cutting.
- **Motion for still images.** An optional slow drift for static backgrounds, under the same Animate backgrounds switch and the same automatic pause rules.
- **Background controls.** A Background group in Settings → Appearance with Background blur, Background dim, and Playback speed beside the existing Animate backgrounds switch. All are per-device, like Glass opacity. Blur at its default looks exactly as today; lowering it lets the wallpaper and its motion show through.
- **Built-in gallery.** Four to six bundled abstract video loops, rendered first-party and approved by the maintainer, offered next to "Choose" wherever a background is picked. Picking an animated background while the switch is off offers to turn it on.
- **Mobile wallpaper.** Mobile gains a device-local wallpaper: a photo or video from the device library or the built-in gallery, shown behind the home list and the conversation under a readability scrim, with its own Animate switch and automatic pause. It is independent of the mobile theme and never leaves the device.
- **Published video caching.** A published theme's video is downloaded once per revision and kept on the device, so remote clients do not re-download it on every launch.
- Fold the four open verification tasks from `appearance-animated-backgrounds` into this change and archive that change, since this one reworks the code they verify.
- Update user docs, the agent theme guide (and its eval case), and translated copy on web and mobile.

## Capabilities

### New Capabilities

- `video-theme-backgrounds`: MP4 and WebM as theme background types, the video layer, in-place pause and resume, the poster frame, behaviour under theme CSS that places the image itself, and per-revision caching of published videos.
- `theme-background-controls`: the per-device Background blur, Background dim and Playback speed settings on web and desktop.
- `built-in-background-gallery`: bundled background loops, where they are offered, and the prompt to enable animation.
- `mobile-wallpaper`: a device-local photo or video wallpaper on mobile, where it shows, its controls, and its pause rules.

### Modified Capabilities

- `animated-theme-backgrounds`: adds the crossfade between still and playing states and the optional drift for static images; removes the "Mobile remains unchanged" requirement, which `mobile-wallpaper` replaces. This capability's main spec is created by archiving `appearance-animated-backgrounds`, which this change does first.

## Impact

- **Contracts**: `video/mp4` and `video/webm` join the theme background types with a separate 64 MB cap; four new client settings (blur, dim, playback speed, still-image motion). No new RPCs.
- **Server**: video extensions in the background file convention, upload type map and content checks, and a per-kind size cap. The asset route already serves byte ranges and the upload already streams to disk.
- **Web / desktop**: `themeBackground.ts` gains a video layer and a three-kind background model (static, animated image, video); the local background store gains a cache for published videos; `index.css` gains blur, dim, drift and crossfade rules; Appearance gains the Background group and search entries; pickers gain the gallery.
- **Mobile**: new wallpaper preference and stored file, a wallpaper layer behind the home and thread screens, a Wallpaper section in Appearance, and `expo-battery` as a new native dependency for Low Power Mode. Native views (composer, terminal, settings) stay opaque.
- **Bundle size**: roughly 6 MB of video assets shared by web, desktop and mobile, loaded only when the gallery opens or a loop is chosen.
- **Performance**: a playing wallpaper repaints continuously by design, under the existing opt-in exception. Video is hardware-decoded, but backdrop filters re-run on every frame; frame times are measured in the real app on web, desktop and a phone, with the existing no-blur fallback threshold.
- **Agents**: `THEME_GUIDE` covers the video types and size cap. The new settings are per-device preferences and are not settable by agents.
- **Docs / evals**: `docs/user/appearance.md`, the mobile appearance docs, `THEME_GUIDE` and its eval case, web and mobile translations. The live eval run stays with the maintainer.
- **Privacy**: nothing new leaves the device. Mobile wallpapers are local files; published theme videos are served by the user's own Tempo server as images are today.
