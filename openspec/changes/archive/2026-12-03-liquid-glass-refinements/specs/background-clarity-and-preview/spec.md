## ADDED Requirements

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
