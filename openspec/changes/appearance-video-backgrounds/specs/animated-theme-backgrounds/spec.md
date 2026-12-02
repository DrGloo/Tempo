## ADDED Requirements

### Requirement: Still and playing states crossfade

With default placement, when an animated image background changes between its still frame and playing, the client SHALL fade between the two rather than cutting. The fade SHALL be skipped when the operating system requests reduced motion.

#### Scenario: Focus returns

- **WHEN** the user returns to Tempo and an animated image background resumes
- **THEN** the still frame fades into the playing image

#### Scenario: Reduced motion

- **WHEN** the operating system's reduced-motion preference is enabled and the setting is toggled
- **THEN** the background changes without a fade

### Requirement: Optional drift for static backgrounds

Settings → Appearance SHALL offer a Still image motion setting with the choices None and Drift, default None. With Drift selected, Animate backgrounds on, default placement, and no pause condition, a static theme background SHALL move in a slow, continuous pan and zoom. Under any pause condition it SHALL hold its current position and continue from there afterwards.

#### Scenario: Default

- **WHEN** a user who has never changed Still image motion turns Animate backgrounds on with a static background
- **THEN** the background does not move

#### Scenario: Drift on

- **WHEN** Still image motion is Drift, Animate backgrounds is on, and Tempo is the focused, visible window
- **THEN** a static background drifts slowly

#### Scenario: Animate backgrounds off

- **WHEN** Still image motion is Drift and Animate backgrounds is off
- **THEN** a static background does not move

#### Scenario: Pause and resume

- **WHEN** the Tempo window loses focus and regains it while a static background is drifting
- **THEN** the drift holds its position while unfocused and continues from it afterwards

#### Scenario: Theme places the image

- **WHEN** the theme's CSS places `var(--theme-background-image)` itself
- **THEN** the drift is not applied

## REMOVED Requirements

### Requirement: Mobile remains unchanged

**Reason**: Mobile now has its own wallpaper with an Animate switch, specified in `mobile-wallpaper`.
**Migration**: None. The web and desktop Animate backgrounds setting is still not shared with mobile; mobile's switch is a separate device-local preference.
