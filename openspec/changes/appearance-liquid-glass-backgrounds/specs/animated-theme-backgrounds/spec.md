## ADDED Requirements

### Requirement: Pause when unfocused setting

Settings → Appearance → Background on web and desktop SHALL offer a "Pause when unfocused" switch (`backgroundPauseOnBlur`) that is off by default, persists per device, can be reset to its default, is included in restore defaults, and is listed in settings search.

#### Scenario: Default state of Pause when unfocused

- **WHEN** a user who has never changed the setting opens Settings → Appearance → Background
- **THEN** the Pause when unfocused switch is shown and is off

#### Scenario: Settings search finds Pause when unfocused

- **WHEN** the user searches settings for "unfocused" or "pause background"
- **THEN** the Pause when unfocused setting is listed among the results

## MODIFIED Requirements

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
