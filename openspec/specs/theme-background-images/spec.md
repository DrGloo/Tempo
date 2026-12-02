# theme-background-images Specification

## Purpose

TBD - created by archiving change appearance-theme-background-images. Update Purpose after archive.

## Requirements

### Requirement: Appearance UI can attach a theme background image

Settings → Appearance on web and desktop SHALL let a user choose a JPEG, PNG, or WebP file of at most 16 MB as the background image for an editable theme (a custom theme, or a published environment theme the client is allowed to update). Built-in themes SHALL require duplication before a background can be attached.

#### Scenario: Upload on a custom theme

- **WHEN** the user opens the theme editor for a custom theme and selects a valid image file
- **THEN** the image is stored with that custom theme on the device and `--theme-background-image` is applied while that theme is active

#### Scenario: Reject oversized or unsupported files

- **WHEN** the user selects a file that is not JPEG/PNG/WebP or exceeds 16 MB
- **THEN** the system refuses the file, leaves any existing background unchanged, and shows an error the user can understand

#### Scenario: Built-in theme has no direct upload

- **WHEN** the user is using only a built-in theme
- **THEN** the UI does not write a background onto the built-in id and instead directs them to duplicate (or create) a theme first

### Requirement: Users can replace and remove a theme background

The Appearance / theme editor controls SHALL allow replacing or removing a theme's background image. Remove SHALL clear the applied CSS variable for that theme.

#### Scenario: Replace

- **WHEN** a theme already has a background and the user chooses a new valid image
- **THEN** the new image replaces the previous one and clients see a new revision (published) or updated local blob (custom)

#### Scenario: Remove

- **WHEN** the user removes the background from a theme
- **THEN** the stored image is deleted for that theme and `--theme-background-image` is cleared when that theme is active

### Requirement: Published theme backgrounds remain server-served

A background attached to a published environment theme SHALL be stored beside the theme file under the environment themes directory and SHALL continue to be served through the existing `environment-theme-background` asset path so local and remote clients of that environment receive it.

#### Scenario: Remote client loads published background

- **WHEN** a web or desktop client connected to an environment selects a published theme that has a background
- **THEN** the client loads the image via the signed asset URL and sets `--theme-background-image`

#### Scenario: Server write from Settings

- **WHEN** a permitted client uploads or deletes a background for a published theme from Settings
- **THEN** the server updates the file beside the theme atomically and publishes an updated `background` revision on the environment themes stream

### Requirement: Custom theme backgrounds are device-local

A background attached to a custom theme SHALL be stored on the client device (not in theme JSON localStorage) and SHALL apply only on that device. A custom theme SHALL NOT fall through to a published theme's background of the same id unless the custom theme has been removed.

#### Scenario: Custom theme suppresses published image without local image

- **WHEN** a custom theme shares an id with a published theme that has a background, and the custom theme has no local background
- **THEN** no published background is shown for that id

#### Scenario: Duplicate copies background

- **WHEN** the user duplicates a published theme that has a background into a custom theme
- **THEN** the custom theme receives a local copy of that image so the look is preserved after duplication

### Requirement: Default placement when theme CSS omits the variable

When a theme has a background image and its CSS does not reference `--theme-background-image`, the client SHALL apply a default rule that paints the conversation workspace with `var(--theme-background-image)` using cover sizing and centered position. When the theme CSS already references the variable, the client SHALL NOT add a second default rule.

#### Scenario: Image visible without custom CSS

- **WHEN** the user attaches a background to a theme with empty or unrelated CSS
- **THEN** the conversation workspace shows the image without the user writing CSS

#### Scenario: Custom CSS wins

- **WHEN** the theme CSS already uses `var(--theme-background-image)`
- **THEN** only that CSS controls placement and the default rule is not injected

### Requirement: Discoverability in Appearance

Settings search and the theme editor SHALL expose background image controls with user-facing copy. Glass opacity MAY note that lower opacity reveals backgrounds; agent and user docs SHALL still describe the filesystem convention for automation.

#### Scenario: Settings search finds background image

- **WHEN** the user searches Appearance settings for "background" or "wallpaper"
- **THEN** the background image control is listed among the results

### Requirement: Mobile remains unchanged

Mobile clients SHALL NOT gain environment theme background upload or apply behavior as part of this change.

#### Scenario: Mobile Appearance

- **WHEN** a user opens Appearance on mobile
- **THEN** there is no control to attach an environment theme background image
