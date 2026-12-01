## Why

Theme background images already accept WebP and PNG, both of which can be animated, so an animated file loops forever behind the app with no way to stop it. That breaks Tempo's "no continuously repainting animations" rule by accident, and users who do want a moving wallpaper have no supported, controllable way to get one.

## What Changes

- Add an **Animate backgrounds** switch in Settings → Appearance, off by default, stored with the other appearance settings (same scope as Glass opacity).
- While the switch is off, an animated theme background shows as a still first frame, in the app and in the theme editor thumbnail. Static images are unaffected.
- While the switch is on, an animated background plays, and pauses to the still frame automatically when the OS asks for reduced motion, when the window is hidden, and when the window is not focused.
- Accept GIF as a theme background type (upload from Settings, the server write path, and the file-beside-theme convention), alongside JPEG, PNG and WebP.
- Record the opt-in exception next to the "no continuously repainting animations" rule so the two do not contradict each other.
- Update user docs, the agent theme guide and translated copy for the new type and switch.

## Capabilities

### New Capabilities

- `animated-theme-backgrounds`: playing or freezing animated theme background images under a user setting and automatic pause conditions, plus GIF as an accepted background type.

### Modified Capabilities

<!-- None in openspec/specs. This builds on the unarchived change `appearance-theme-background-images`; GIF acceptance is specified here as an added requirement. -->

## Impact

- **Contracts**: one new boolean client setting; `image/gif` added to the theme background MIME list. No new RPCs.
- **Server**: `gif` added to the background extensions, upload magic-byte check and asset content type. Nothing else changes; the server never decides whether an image animates.
- **Web / desktop**: `themeBackground.ts` gains still-frame generation and a play/pause state; Appearance settings gains the switch and a search entry; file pickers and validation accept GIF.
- **Mobile**: unchanged.
- **Performance**: a playing wallpaper repaints continuously by design. It is opt-in and pauses when Tempo is not in use. Its cost under the wallpaper chrome's backdrop filters (sidebar and main column) is measured in verification against a fixed threshold, with a no-blur fallback if it is crossed.
- **Agents**: the switch is a per-client preference and is not settable by agents; `THEME_GUIDE` mentions GIF and the switch.
- **Docs / evals**: `docs/user/appearance.md`, `THEME_GUIDE` (model-facing, so the theme eval applies), `AGENTS.md` rule note, web translations. The live eval run needs a paid model key and stays with the maintainer.
