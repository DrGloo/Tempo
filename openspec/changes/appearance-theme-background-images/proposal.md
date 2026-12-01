## Why

Published environment themes can already carry a full-size background image (JPEG/PNG/WebP beside the theme file, served as `--theme-background-image`), but users can only set one by asking an agent or copying a file into `themesDir`. Settings → Appearance already owns themes, glass opacity, and the theme editor—yet has no control to pick, preview, or remove a background. That leaves a shipped capability invisible to anyone who does not know the filesystem convention.

## What Changes

- Add a **Background image** control in Settings → Appearance / the theme editor so users can upload, replace, preview, and remove an image for a theme (JPEG, PNG, or WebP, up to 16 MB).
- When an image is set and the theme has no CSS that references `var(--theme-background-image)`, apply a default placement rule for the conversation workspace so the image is visible without writing custom CSS.
- Let **custom (device-local) themes** store a background locally (same UX as published themes). Today a custom theme that shares an id with a published theme suppresses the published image with no replacement.
- Add a **server write path** to create, replace, and delete the image beside a published environment theme (today only filesystem + agent shell writes work; clients have no upload RPC).
- Surface whether a theme has a background in the theme library / editor (badge or preview hint), and keep agent/`tempo_theme_*` guidance aligned with the UI path.
- Update user docs so Appearance covers the UI; agents remain able to set backgrounds via the existing file convention.

Out of scope: mobile (environment themes do not apply), attaching backgrounds to built-in themes without duplicating first, independent appearance-level wallpaper that ignores the selected theme, bundling images into theme JSON export/import in v1, and continuously animated or video backgrounds.

## Capabilities

### New Capabilities

- `theme-background-images`: User-facing and server behavior for attaching, storing, serving, applying, and removing a theme background image from Appearance / Themes on web and desktop.

### Modified Capabilities

None. `openspec/specs/` has no existing capabilities for themes or appearance.

## Impact

- `packages/contracts`: asset/upload or environment-theme write schemas for background put/delete; optional theme metadata already exposes `background` revision.
- `apps/server`: write/delete beside `themesDir`; extend asset access or a dedicated upload flow; `EnvironmentThemeService` revision signaling unchanged in spirit.
- `apps/web`: Theme Editor / Appearance UI; extend `themeBackground.ts` for custom-theme local blobs; settings search + i18n; default CSS injection when needed.
- `apps/desktop`: inherits web UI; may use native file picker patterns already used for theme import.
- `apps/mobile`: none for this change.
- `packages/shared`: theme guide text if the UI path should be mentioned for agents.
- `docs/user/appearance.md`: document the Settings control alongside the agent/filesystem path.
- Privacy: images stay on the user's machine / their Tempo server; no telemetry. Published theme backgrounds remain readable by any client of that environment (same as today).
