## ADDED Requirements

### Requirement: Decoupled canvas visibility over theme backgrounds

On web and desktop, the conversation canvas (`[data-slot="sidebar-inset"]`) SHALL NOT apply the opaque `--glass-opacity` fill or forced brightness/contrast crush over a theme background. Wallpaper visibility on the canvas SHALL be controlled by Background blur and Background dim, while Glass opacity controls floating chrome and the sidebar.

#### Scenario: Lowering blur and dim reveals a crisp wallpaper

- **WHEN** a user has a custom or gallery theme background active and sets Background blur to 0% and Background dim to 0%
- **THEN** the wallpaper is shown clearly and vibrantly behind the conversation without brightness crushing or an 80% opaque overlay

#### Scenario: Adjusting Glass opacity preserves canvas clarity

- **WHEN** a user raises Glass opacity to 90% so menus and the composer are more solid
- **THEN** the conversation wallpaper remains clearly visible according to Background blur and Background dim

### Requirement: Clearer default wallpaper presentation

Default Background blur and Background dim values on web/desktop, and the mobile wallpaper scrim floor, SHALL allow custom and animated backgrounds to be clearly visible out of the box without washing out text.

#### Scenario: Default web/desktop wallpaper clarity

- **WHEN** a user with default appearance settings applies a custom image or video background
- **THEN** the wallpaper and its motion are clearly recognizable behind the conversation while text remains readable

#### Scenario: Mobile low-dim wallpaper clarity

- **WHEN** a mobile user sets Wallpaper dim to 0%
- **THEN** the scrim opacity is at most 20% so the chosen photo or video shows through clearly

### Requirement: Live previews for animated backgrounds

The background gallery and theme editor thumbnail SHALL preview animated backgrounds live on demand without decoding all gallery loops at once.

#### Scenario: Hovering or focusing a gallery loop plays a preview

- **WHEN** a user hovers or focuses a loop card in the Background gallery and reduced motion is not active
- **THEN** that loop plays muted inside the card and stops when focus/hover leaves

#### Scenario: Theme editor thumbnail previews active video

- **WHEN** a user selects a video background in the theme editor while Animate backgrounds is enabled and reduced motion is off
- **THEN** the thumbnail previews the looping video instead of staying frozen on the poster
