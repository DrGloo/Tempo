## Context

`appearance-theme-background-images` paints a theme's image behind the whole app. `apps/web/src/themeBackground.ts` resolves the image for the active theme and sets `--theme-background-image` on `:root` through one `show(url)` function. There are three sources, and each already has the image as a `Blob` at some point:

| Source                       | Where the blob is                                                      |
| ---------------------------- | ---------------------------------------------------------------------- |
| Custom theme                 | `themeBackgroundStore.ts` reads it from IndexedDB, exposes a URL       |
| Published environment theme  | `fetchPublishedThemeBackgroundBlob`, turned into a URL in `apply`      |
| Theme editor draft / preview | The picked `File`; the editor passes a URL to `previewThemeBackground` |

The image is drawn as a CSS background, so an animated WebP or APNG loops with no control. The editor's thumbnail (`ThemeBackgroundSection`) draws the same URL and loops too.

Constraints:

- `AGENTS.md`: "No continuously repainting animations; they peg the GPU on high-refresh displays." The maintainer has signed off on an opt-in exception for this feature.
- Wallpaper chrome is expensive under motion: the sidebar and the main column (`[data-slot="sidebar-inset"]::before`) both use `--theme-background-backdrop`, a doubled blur plus a brightness adjustment, re-run on every frame of a moving backdrop.
- Published theme images are served to every client of an environment, including remote ones; per-client behaviour must not need server state.
- `glassOpacity` lives in `ClientSettingsSchema` / `ClientSettingsPatch` and is pushed onto the root element from the settings effect in `appInit.tsx`. There is no app-wide motion setting.
- Unit tests run without `createImageBitmap` or a real canvas; browser tests exist for what needs them.

Decisions already made with the maintainer: animated images only (animated WebP, APNG, and GIF as a new type); one Appearance switch, off by default; auto-pause on OS reduced motion, hidden window, and unfocused window.

## Goals / Non-Goals

**Goals:**

- Animated backgrounds never move unless the user turned the switch on, in the app and in the editor thumbnail.
- With the switch on, motion stops whenever Tempo is not the window in use.
- No server or wire change beyond accepting GIF.
- Static backgrounds behave exactly as today, with no re-encoding.

**Non-Goals:**

- Video wallpapers (MP4/WebM) or a `<video>` layer.
- Built-in motion effects on static images.
- A per-theme animate flag, or a published-theme field for it.
- Pausing on battery power.
- Mobile.
- Playback controls (speed, loop count) or frame-accurate resume.
- An agent-settable switch: it is a per-client preference, like Glass opacity, so no MCP tool changes it. The agent theme guide tells agents to point the user at the switch.

## Decisions

### 1. One client setting, off by default

**Choice:** Add `animateBackgrounds: boolean` (default `false`) to `ClientSettingsSchema` and `ClientSettingsPatch` beside `glassOpacity`, a switch row in `AppearanceSettingsPanel` directly under Glass opacity (existing `Switch` and `SettingsRow` primitives, with a reset action), and a settings-search entry. The settings effect in `appInit.tsx` passes the value to `themeBackground.ts`, the same way it pushes Glass opacity onto the root.

**Why:** Whether motion is acceptable depends on the device, not the theme. Off by default keeps the project rule true unless the user opts in.

**Alternatives considered:** A per-theme flag: needs a new field on published themes and the wire, and still needs a device override. On by default: surprises users who uploaded an animated file by accident.

### 2. Freeze by swapping the URL, not by pausing the image

**Choice:** Browsers cannot pause an animated CSS background. For an animated image the client holds two object URLs, the file and a still frame, and `--theme-background-image` points at the one the play state selects.

One small module, `apps/web/src/themeBackgroundStill.ts`, owns this for all three sources:

- `isAnimatedImage(blob)`: header detection (decision 3).
- `makeStillFrame(blob)`: decode with `createImageBitmap` (first frame), draw to a canvas capped at a maximum dimension, encode to a blob. Returns `null` when decoding fails.

Each source produces the same shape, `{ fileUrl, stillUrl }`, where `stillUrl` is `undefined` for a static image and `null` when a still could not be made:

- The custom store builds it when it reads or commits a record, and revokes both URLs together when the entry is replaced (including replacements announced by another tab).
- `applyThemeBackground` builds it from the published blob.
- `previewThemeBackground` takes the draft `Blob` (or the source theme's image) instead of a bare URL.

`show()` takes that shape and picks the URL. Before switching to a URL that has not been painted yet it waits for `new Image().decode()` so the swap does not flash an empty frame.

**Why:** It works for default placement and for theme CSS that references the variable, needs no new DOM layer, and keeps the server out of it.

**Alternatives considered:** A `<canvas>`/`<img>` layer driven by `ImageDecoder`: real pause and resume, but a rendering layer theme CSS cannot target and an API that is not available everywhere. Generating the still on the server: image tooling on the server for a client-side preference.

**Consequence:** Resuming restarts the animation from its first frame. Accepted.

### 3. Detect animation from the file header

**Choice:** Read the bytes, not the MIME type (published images arrive as a blob whose type only says "image"):

- PNG: walk chunk headers from byte 8 and report animated if an `acTL` chunk appears before the first `IDAT`. Do not assume it sits in a fixed prefix; ancillary chunks such as `iCCP` can be large.
- WebP: `RIFF....WEBP` with a `VP8X` chunk whose flags byte has the animation bit (`0x02`) set.
- GIF (`GIF87a` / `GIF89a`): always treated as animated.

Static images skip still generation.

**Why:** Deterministic, cheap, and independent of browser decoder APIs. Treating every GIF as animated costs one extra still for the rare single-frame GIF.

**Alternatives considered:** `ImageDecoder.tracks.frameCount`: accurate but not universally available. Always generating a still: wasteful and lossy for the common static case.

### 4. Play state is derived, in one place

**Choice:** `playing = setting on AND image is animated AND NOT prefers-reduced-motion AND document visible AND window in use`. `themeBackground.ts` owns it: `startThemeBackground` listens to the `prefers-reduced-motion` media query, `visibilitychange`, and window `focus`/`blur`, and re-runs `show()` when the result changes. "In use" is `document.hasFocus()` **or** the active element being an `iframe`/`webview`, because focus inside the desktop browser panel's webview can report the document as unfocused (the existing check in `GitHubStarPrompt.tsx` handles the same case). The root carries `data-theme-background-animated` only while playing.

The editor thumbnail in `ThemeBackgroundSection` reads the same derived URL, so it never plays when the app background would not.

**Why:** These are external browser signals, which is what this module already synchronises with; components stay unaware and no state-sync effect is added.

**Alternatives considered:** Pausing only when hidden: leaves a visible but unused Tempo window animating all day, which is the case the rule exists for.

### 5. GIF as an accepted type

**Choice:** Add `image/gif` to `THEME_BACKGROUND_MIME_TYPES` and `gif` (last in precedence) to the server's `THEME_BACKGROUND_EXTENSIONS`, the upload's MIME-to-extension map and magic-byte check (`GIF87a` / `GIF89a`). The asset route already knows `.gif`; confirm it serves `image/gif` for this resource. Client validation, both file pickers, and the hint copy follow the contract constant. The 16 MB cap is unchanged.

**Why:** GIF is what most people mean by an animated wallpaper; the allowlist is the only thing keeping it out.

### 6. Backdrop filters under a playing wallpaper

**Choice:** Measure during verification with a fixed method: with a large animated background playing and the sidebar open, sample `requestAnimationFrame` intervals for five seconds with the wallpaper chrome's `backdrop-filter` on and again with it off. If the 95th-percentile frame time with filters on is more than 1.5× the time with them off, or over 20 ms, ship the fallback: while `data-theme-background-animated` is present, set `backdrop-filter: none` on the wallpaper chrome (the sidebar and `[data-slot="sidebar-inset"]::before`) and raise its tint to at least 70% so text stays readable without blur. Otherwise ship without the fallback.

**Why:** The cost is real but hardware-dependent, and dropping blur costs readability, so it should follow a measurement rather than a guess. The rule is fixed in advance so the outcome is not a judgment call.

### 7. Keep the rule and the exception together

**Choice:** Amend the Taste line in `AGENTS.md` to name this one opt-in, auto-pausing exception. No new internal doc page.

### 8. Surfaces

- **Entry points:** the Appearance switch and settings search. No keybinding or command-palette action; it is a set-once preference.
- **Clients:** web and desktop share the code. Mobile is unchanged and ignores the new setting key.
- **Agents:** not settable by agents (see Non-Goals); `THEME_GUIDE` mentions GIF and the switch.
- **Reverse state:** the switch toggles live in both directions; reset returns it to off.
- **Connection modes:** play state is client-only; GIF upload and serving use the existing signed routes, already verified over LAN.
- **Languages:** new and changed web strings are translated in every locale.

## Risks / Trade-offs

- **[Risk] GPU and battery cost while playing** → Off by default; pauses when unfocused, hidden, or under OS reduced motion; fallback per decision 6.
- **[Risk] Focus detection in the desktop shell** → `hasFocus()` plus the iframe/webview check; verified in the desktop app. A wrong answer only freezes or restarts the loop.
- **[Risk] Blank frame on swap** → Decode the next URL before switching.
- **[Risk] Still-frame memory for very large images** → Cap the canvas dimension; revoke both URLs with the image revision.
- **[Risk] A browser cannot decode the first frame** → Show nothing rather than the animated file while not playing, so "off" never animates.
- **[Risk] Large animated files decode slowly** → 16 MB stays the cap; nothing else is added.
- **[Trade-off] Animation restarts on resume** → Accepted for simplicity.
- **[Trade-off] The theme eval needs a paid model key** → Agents update the case text and do a dry run; the live run is the maintainer's.

## Migration Plan

- Existing animated WebP/APNG backgrounds stop moving after upgrade until the user turns the switch on. This is the intended correction; the docs and the switch description say so.
- Stored settings without the new key decode to off.
- Rollback: remove the switch and the GIF type; stored `.gif` files are then ignored by the watcher like any other unknown extension.

## Open Questions

- None. Decision 6 is settled by the measurement in verification.
