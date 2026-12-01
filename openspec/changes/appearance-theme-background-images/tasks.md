## 1. Contracts and server write path

- [x] 1.1 Add contracts for uploading and deleting an environment theme background (mime/size limits aligned with existing 16 MB JPEG/PNG/WebP rules)
- [x] 1.2 Implement server write: atomic replace of `themesDir/<themeId>.<ext>`, remove sibling extensions for that id, delete on remove
- [x] 1.3 Gate write/delete on environment theme mutation permission; keep read via existing `environment-theme-background` asset
- [x] 1.4 Ensure write/delete bumps `EnvironmentTheme.background` revision and emits `environmentThemesUpdated`
- [x] 1.5 Add server tests for upload, replace, delete, oversized/invalid type, missing theme, and permission refusal

## 2. Client apply path

- [x] 2.1 Add IndexedDB (or equivalent) storage for custom-theme background blobs keyed by theme id
- [x] 2.2 Extend `themeBackground.ts` to apply custom-theme local images; keep “custom id without local image suppresses published image”
- [x] 2.3 On Duplicate of a published theme with a background, copy the image into custom storage
- [x] 2.4 On custom theme remove, delete its stored background blob
- [x] 2.5 Inject default conversation-workspace CSS when a background is active and theme CSS does not reference `--theme-background-image`
- [x] 2.6 Extend `themeBackground` unit tests for custom local apply, suppress-without-local, default CSS gating, and cleanup

## 3. Appearance / theme editor UI

- [x] 3.1 Add Background image section to the theme editor: thumbnail, Choose/Replace, Remove, format and size copy
- [x] 3.2 Wire upload for custom themes (local store) and for published themes (server write) when permitted; otherwise prompt Duplicate
- [x] 3.3 Block direct attach on built-in themes; require Create/Duplicate first
- [x] 3.4 Add settings search entries for background image / wallpaper
- [x] 3.5 Soften glass-opacity description to mention revealing backgrounds when useful
- [x] 3.6 Add web i18n strings and run i18n generate/check for touched keys
- [x] 3.7 Add browser/unit coverage for editor upload/replace/remove and validation errors

## 4. Docs and agent alignment

- [x] 4.1 Update `docs/user/appearance.md` Background image section for the Settings UI path
- [x] 4.2 Update `THEME_GUIDE` to mention Settings → Appearance alongside the filesystem convention
- [x] 4.3 Confirm existing theme-background eval still matches guidance; adjust only if guide wording breaks the case

## 5. Verification

- [x] 5.1 Run targeted tests for server theme background write, `themeBackground`, and theme editor coverage
- [x] 5.2 Run `vp run check:changed` on touched packages (format/lint/knip green; typecheck fails on pre-existing antigravityAuthSupport errors unrelated to this change)
- [x] 5.3 Smoke in web: attach image on custom theme, confirm conversation shows it; lower glass opacity; remove image; duplicate published theme with background and confirm local copy
