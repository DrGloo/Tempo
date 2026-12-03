# animated-theme-backgrounds Specification

## Purpose

TBD - created by archiving change appearance-animated-backgrounds. Update Purpose after archive.

## Requirements

### Requirement: Animate backgrounds setting

Settings → Appearance on web and desktop SHALL offer an "Animate backgrounds" switch that is off by default, persists with the other appearance settings, can be reset to its default, and is listed in settings search.

#### Scenario: Default state

- **WHEN** a user who has never changed the setting opens Settings → Appearance
- **THEN** the Animate backgrounds switch is shown and is off

#### Scenario: Setting persists

- **WHEN** the user turns the switch on and reloads the app
- **THEN** the switch is still on

#### Scenario: Settings search finds the switch

- **WHEN** the user searches settings for "animate" or "animated background"
- **THEN** the Animate backgrounds setting is listed among the results

### Requirement: Animated backgrounds are still unless enabled

When the Animate backgrounds setting is off, the client SHALL show an animated theme background as a still image of its first frame and SHALL NOT play it. Static theme backgrounds SHALL be shown unchanged regardless of the setting.

#### Scenario: Animated image with the setting off

- **WHEN** the active theme has an animated WebP, animated PNG, or GIF background and the setting is off
- **THEN** the background shows a single still frame and does not move

#### Scenario: Static image is unaffected

- **WHEN** the active theme has a non-animated JPEG, PNG, or WebP background
- **THEN** the original image is shown whether the setting is on or off

#### Scenario: Still frame cannot be produced

- **WHEN** the setting is off and the client cannot decode a still frame from an animated background
- **THEN** the client shows no background image rather than playing the animation

### Requirement: Animated backgrounds play when enabled

When the Animate backgrounds setting is on and no pause condition applies, the client SHALL play an animated theme background, both with default placement and when the theme's CSS places `var(--theme-background-image)` itself.

#### Scenario: Turning the setting on

- **WHEN** the user turns the setting on while the active theme has an animated background and Tempo is the focused, visible window
- **THEN** the background starts playing without a reload

#### Scenario: Turning the setting off

- **WHEN** the user turns the setting off while an animated background is playing
- **THEN** the background returns to its still frame without a reload

#### Scenario: Theme editor preview follows the setting

- **WHEN** the user picks an animated image in the theme editor
- **THEN** the live preview plays or stays still under the same rules as a saved background

#### Scenario: Theme editor thumbnail follows the setting

- **WHEN** the theme editor shows a thumbnail of an animated background while the setting is off or a pause condition applies
- **THEN** the thumbnail shows the still frame and does not move

#### Scenario: Switching does not flash

- **WHEN** an animated background changes between playing and its still frame
- **THEN** the background does not show an empty frame in between

### Requirement: Automatic pause

Even with the Animate backgrounds setting on, the client SHALL pause playback (showing the still frame or paused video frame) while the operating system requests reduced motion or while the window or tab is hidden/minimized. When the optional "Pause when unfocused" setting is turned on, the client SHALL also pause while the Tempo window is not focused. Playback SHALL resume automatically when no active pause condition applies.

#### Scenario: OS reduced motion

- **WHEN** the setting is on and the operating system's reduced-motion preference is enabled
- **THEN** the animated background pauses on its still or paused frame

#### Scenario: Window hidden or minimized

- **WHEN** the setting is on and the Tempo tab or window becomes hidden or minimized
- **THEN** the animated background stops playing

#### Scenario: Window loses focus with Pause when unfocused off (default)

- **WHEN** Animate backgrounds is on, Pause when unfocused is off, and the user switches focus to another application while Tempo remains visible on screen
- **THEN** the animated background keeps playing

#### Scenario: Window loses focus with Pause when unfocused on

- **WHEN** Animate backgrounds is on, Pause when unfocused is on, and the user switches focus to another application while Tempo stays visible
- **THEN** the animated background pauses on its still or paused frame

#### Scenario: Focus returns when Pause when unfocused is on

- **WHEN** Pause when unfocused is on and the user returns focus to a visible Tempo window with no other pause condition active
- **THEN** the animated background plays again

#### Scenario: Focus inside an embedded panel

- **WHEN** Pause when unfocused is on and keyboard focus moves into a panel embedded in the Tempo window
- **THEN** the animated background keeps playing

### Requirement: GIF theme backgrounds

Theme backgrounds SHALL accept GIF files of at most 16 MB wherever JPEG, PNG, and WebP are accepted: the theme editor, published theme uploads from Settings, and a file saved beside a published theme. The server SHALL verify that an uploaded GIF's content is a GIF before storing it.

#### Scenario: Upload a GIF to a custom theme

- **WHEN** the user chooses a valid GIF in the theme editor and saves
- **THEN** the GIF is stored as that theme's background on the device

#### Scenario: Upload a GIF to a published theme

- **WHEN** a permitted client uploads a valid GIF for a published theme
- **THEN** the server stores it beside the theme file, removes that theme's other background files, and publishes a new background revision

#### Scenario: GIF saved beside a theme file

- **WHEN** a `<themeId>.gif` file of at most 16 MB is placed beside a published theme's file
- **THEN** clients receive it as that theme's background

#### Scenario: Content is not a GIF

- **WHEN** an upload declared as GIF does not contain GIF data
- **THEN** the server refuses it and keeps any existing background

### Requirement: Animation is a client preference

The Animate backgrounds setting SHALL apply per client. It SHALL NOT be stored on a theme, sent with a published theme, or changed by an agent tool.

#### Scenario: Two clients, one published theme

- **WHEN** two clients show the same published theme with an animated background and only one has the setting on
- **THEN** the background plays on that client and stays still on the other

#### Scenario: Stored settings from before this change

- **WHEN** a client loads settings saved before the setting existed
- **THEN** the setting is off

### Requirement: Mobile remains unchanged

Mobile clients SHALL NOT gain the Animate backgrounds setting or animated background behavior as part of this change.

#### Scenario: Mobile Appearance

- **WHEN** a user opens Appearance on mobile
- **THEN** there is no Animate backgrounds control

### Requirement: Pause when unfocused setting

Settings → Appearance → Background on web and desktop SHALL offer a "Pause when unfocused" switch (`backgroundPauseOnBlur`) that is off by default, persists per device, can be reset to its default, is included in restore defaults, and is listed in settings search.

#### Scenario: Default state of Pause when unfocused

- **WHEN** a user who has never changed the setting opens Settings → Appearance → Background
- **THEN** the Pause when unfocused switch is shown and is off

#### Scenario: Settings search finds Pause when unfocused

- **WHEN** the user searches settings for "unfocused" or "pause background"
- **THEN** the Pause when unfocused setting is listed among the results
