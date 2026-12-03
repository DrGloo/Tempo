## ADDED Requirements

### Requirement: Single solid fallback for glass surfaces

On web and desktop, every Liquid Glass surface SHALL render as a solid theme-coloured surface with no backdrop blur, sheen, or specular top highlight whenever the browser lacks `backdrop-filter`, the OS asks for reduced transparency, or Glass opacity is 100%. One rule SHALL drive this for all surfaces.

#### Scenario: Glass opacity at 100%

- **WHEN** the user sets Glass opacity to 100%
- **THEN** the composer, sidebar, popovers, menus, dialogs, alerts, and glass buttons render solid with no backdrop blur

#### Scenario: Reduced transparency

- **WHEN** `prefers-reduced-transparency: reduce` is active
- **THEN** every Liquid Glass surface renders solid, keeping its border and elevation shadow

### Requirement: Theme-authored composer outline

When a theme palette is active, the chat composer outline and inner highlight SHALL use that theme's toolbar and input colours, falling back to the Liquid Glass specular edge only when no theme palette applies.

#### Scenario: Custom theme composer outline

- **WHEN** a custom theme with a toolbar border colour is active
- **THEN** the composer outline uses that toolbar border colour

### Requirement: Elevation-appropriate shadows

Tooltips SHALL use a light shadow rather than the overlay elevation shadow, and the floating sidebar SHALL keep its elevation shadow while a theme background is active.

#### Scenario: Tooltip shadow

- **WHEN** a tooltip-style popover opens
- **THEN** it shows a light shadow, not the elevated dialog shadow

#### Scenario: Floating sidebar over a wallpaper

- **WHEN** the sidebar uses the floating variant and a theme background is active
- **THEN** the sidebar keeps its ambient elevation shadow along with its specular top highlight

### Requirement: Opaque mobile fallback without blur

On Android, where no blur is available, the mobile glass fallback SHALL paint an opaque theme fill with no translucent sheen, and fallback borders SHALL come from theme tokens.

#### Scenario: Android floating control over messages

- **WHEN** the floating working control or scroll-to-end button sits over message text on Android
- **THEN** the text behind it does not show through
