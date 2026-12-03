# background-clarity-and-preview Specification

## Purpose

Defines how theme backgrounds stay visible yet readable behind the conversation (canvas blur, dim, and the reading veil) and how animated backgrounds are previewed in the gallery and theme editor.

## Requirements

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

### Requirement: Reading veil behind the conversation column

On web and desktop, while a theme background is active, the conversation area SHALL paint a static band of the theme background colour behind the centred chat column, fading to transparent toward the sides, so conversation text stays readable over any wallpaper. The veil SHALL NOT animate or use `backdrop-filter`, and it SHALL become fully solid when reduced transparency is requested.

#### Scenario: Light theme over a dark video

- **WHEN** a light theme is active with a dark animated wallpaper at default blur and dim
- **THEN** the message text sits on a light veil behind the chat column, while the wallpaper stays vivid beside the column

#### Scenario: Wide window

- **WHEN** the window is much wider than the chat column
- **THEN** the area outside the column shows the wallpaper without the veil

### Requirement: No canvas blur at 0%

Background blur SHALL map linearly to a 0–20 px canvas blur. When Background blur is 0%, the conversation canvas SHALL apply no `backdrop-filter`.

#### Scenario: Blur at the default

- **WHEN** Background blur is at its 25% default
- **THEN** the canvas blurs the wallpaper by 5 px

#### Scenario: Blur set to zero

- **WHEN** the user sets Background blur to 0%
- **THEN** the canvas has no backdrop-filter layer

### Requirement: Editor thumbnail uses the active background video

The theme editor thumbnail live preview SHALL play the video already loaded as the theme background (which shows the editor's draft) and SHALL NOT create its own object URL for the draft file.

#### Scenario: Draft video selected

- **WHEN** the user selects a video file in the theme editor with Animate backgrounds on and reduced motion off
- **THEN** the thumbnail plays the same video source as the background
