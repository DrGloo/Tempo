## Context

Tempo already supports theme background images end-to-end for **published environment themes**:

```
themesDir/<themeId>.json  +  themesDir/<themeId>.{webp,png,jpg,jpeg}
                │
                ▼
EnvironmentThemeService.findThemeBackground → EnvironmentTheme.background (revision)
                │
                ▼
AssetAccess "environment-theme-background" → signed URL
                │
                ▼
themeBackground.ts → blob URL → --theme-background-image on :root
                │
                ▼
Theme CSS must reference var(--theme-background-image)
```

Constraints that shape the design:

- Custom themes live in **browser localStorage** (`tempo:themes:v1`). When a custom theme shares an id with a published one, `applyThemeBackground` **suppresses** the published image (no local substitute today).
- Custom CSS cannot load remote/file `url()` (security); backgrounds must use `--theme-background-image`.
- Glass opacity in Appearance already lets chrome go translucent so an image can show through.
- Mobile does not consume environment themes.
- Clients have **no write API** for theme backgrounds; only filesystem / agent shell / MCP theme JSON publish.
- Agent path remains: copy image beside theme file + CSS using the CSS variable (evals already cover this).

## Goals / Non-Goals

**Goals:**

- Make background images a first-class control in Settings → Appearance (theme editor / theme library).
- Keep the existing published-theme storage and serving model; add a client-reachable write/delete path.
- Give custom themes the same UX with device-local storage.
- Ensure a newly attached image is visible without requiring the user to author CSS.
- Preserve agent/filesystem workflows and remote/LAN asset serving.

**Non-Goals:**

- Appearance-level wallpaper independent of the selected theme.
- Mobile theme backgrounds.
- Editing backgrounds on built-in themes without duplicating.
- Packaging the image inside theme JSON export/import (v1).
- Video, animated WebP loops that continuously repaint, or multi-layer wallpaper editors.
- Changing glass opacity semantics beyond documenting its relationship to backgrounds.

## Decisions

### 1. Theme-scoped images, not a global Appearance wallpaper

**Choice:** Background images remain owned by a theme (published or custom). The UI lives in the theme editor (and is discoverable from Appearance → Themes), not as a floating wallpaper setting that overrides every theme.

**Why:** Matches the shipped model, asset tag, docs, and agent guide. A global wallpaper would fight theme CSS and the "saved custom theme wins its id" rule.

**Alternatives considered:** Global `settings.backgroundImage` in unified settings — simpler mental model for "set my wallpaper," but duplicates storage, breaks theme export identity, and conflicts when switching themes that already ship an image.

### 2. Two storage backends, one client apply path

**Choice:**

| Theme kind                  | Image storage                               | How `--theme-background-image` is set            |
| --------------------------- | ------------------------------------------- | ------------------------------------------------ |
| Published environment theme | File beside theme in `themesDir` (existing) | Existing asset mint + fetch → blob URL           |
| Custom theme                | IndexedDB (or equivalent) keyed by theme id | Object URL from local blob; no server round-trip |
| Built-in                    | None                                        | User must Duplicate first                        |

Extend `applyThemeBackground` so custom themes with a local image apply it; keep the rule that a custom theme without a local image does not fall through to a published image of the same id (avoids surprising inheritance).

**Why:** Custom themes are already device-local; stuffing multi‑MB binaries into localStorage is unsafe. IndexedDB mirrors that locality. Published themes stay server-authoritative for multi-device / remote clients.

**Alternatives considered:** Force "Publish theme" before attaching an image — fewer code paths, worse UX for the Settings theme editor. Embedding `data:` URLs in theme `css` — already rejected by size and security limits.

### 3. Server write API for published backgrounds

**Choice:** Add a guarded environment RPC (or attachment-like upload completing into `themesDir`) that:

1. Accepts JPEG/PNG/WebP ≤ 16 MB for a valid publishable `themeId` that already has a theme file (or is being created).
2. Writes atomically (temp file + rename) as `<themeId>.<ext>`, removing other extensions for that id so only one image wins (same precedence as `THEME_BACKGROUND_EXTENSIONS`).
3. Deletes the image files for that id on remove.
4. Triggers the existing theme directory watch / `environmentThemesUpdated` stream so `background` revision updates.

Reuse patterns from attachment upload (mint URL → PUT bytes) or a single multipart/RPC binary write—whichever fits AssetAccess with the least new surface. Auth: same scope as other environment theme mutations (owner/full-access environment ops), not guest.

**Why:** Without a write path, Settings UI cannot work over LAN/Tailscale or for users who never touch the server filesystem.

### 4. Default CSS placement when missing

**Choice:** When a theme has a background and its `css` does not already reference `--theme-background-image`, the client injects a default rule equivalent to:

```css
html {
  background: var(--theme-background-image) center / cover no-repeat fixed;
}
```

Chrome (sidebar and workspace) becomes translucent with glass opacity so the wallpaper
reads as one continuous app background.

Themes that already customize placement keep their CSS. An explicit "use default placement" vs custom remains optional for v1—if custom CSS mentions the variable, do not double-apply.

**Why:** Today an image with no CSS is invisible; that is the main footgun. Auto-default makes the Appearance control feel like it works.

### 5. UI placement

**Choice:**

- Primary: **Theme editor** section "Background image" — thumbnail, Choose/Replace, Remove, format/size hint; works while creating or editing custom themes and when editing a duplicated copy of a published theme.
- For a selected **published** theme the user has not duplicated: offer "Add background" that either (a) uploads to the published theme when the client has permission, or (b) prompts Duplicate then attaches locally—prefer (a) when the environment allows theme writes, else Duplicate.
- Appearance search: index "background image", "wallpaper".
- Glass opacity row description can mention that lower opacity reveals backgrounds (copy tweak only).

**Why:** Backgrounds are theme assets; the editor already owns colors and CSS. Appearance is where users already look for look-and-feel.

### 6. Duplicate and delete semantics

**Choice:** Duplicating a published theme that has a background copies the image into the custom theme's IndexedDB entry (fetch via existing asset URL). Removing a custom theme deletes its IndexedDB image. Removing a published background uses the new delete API and does not delete the theme JSON.

### 7. Agents and docs

**Choice:** Keep filesystem + CSS variable as the agent path. Update `THEME_GUIDE` / user docs to mention Settings → Appearance as the human path. No new MCP tool required if shell copy remains valid; optional later: `tempo_theme_set` accepting a path is out of scope.

## Risks / Trade-offs

- **[Risk] Large images hurt remote clients / memory** → Keep 16 MB cap; continue blob-URL caching keyed by revision; clear on theme change (existing behavior).
- **[Risk] Default CSS fights a carefully transparent chat layout** → Only inject when CSS does not reference the variable; document override via Custom CSS.
- **[Risk] IndexedDB vs multi-device** → Custom theme backgrounds stay device-local (same as custom themes). Users who need sync publish the theme + upload to `themesDir`.
- **[Risk] Permission gaps on remote guest links** → Gate upload/delete on environment write permission; read path unchanged (any client of the environment may load published backgrounds today).
- **[Risk] Theme editor draft preview id** → Existing `themeBackground` already tracks applied id vs preview; local custom drafts must feed the same apply path during live preview.
- **[Trade-off] No export of image in JSON** → Sharing a theme file alone will not include the wallpaper until a later change; document that.

## Migration Plan

- No migration of existing theme files; images already on disk keep working.
- Clients without the new UI still consume published backgrounds as today.
- Rollback: revert UI + write API; filesystem images remain valid for agents.

## Open Questions

- Exact upload transport (dedicated RPC vs reuse attachment upload pipeline landing in `themesDir`)—decide during implementation by whichever AssetAccess change is smaller.
- Whether published-theme edit from Settings requires "Duplicate" always for non-owners, or inline upload when `environmentThemes` write is allowed—prefer capability-gated inline upload.
