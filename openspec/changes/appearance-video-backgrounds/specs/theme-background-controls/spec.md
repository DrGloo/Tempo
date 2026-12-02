## ADDED Requirements

### Requirement: Background group in Appearance

Settings → Appearance on web and desktop SHALL group the background display settings together: Animate backgrounds, Still image motion, Background blur, Background dim, and Playback speed. Each SHALL persist with the other appearance settings, be resettable to its default, and be listed in settings search.

#### Scenario: Defaults reproduce the previous look

- **WHEN** a user who has never changed these settings views a theme with a background
- **THEN** the app looks the same as before these settings existed

#### Scenario: Settings search

- **WHEN** the user searches settings for "blur", "dim", or "playback speed"
- **THEN** the matching background setting is listed

#### Scenario: Reset

- **WHEN** the user resets a background setting that differs from its default
- **THEN** it returns to the default and the background updates without a reload

### Requirement: Background blur

The Background blur setting SHALL control how strongly the app's surfaces blur the wallpaper behind them, from none to the current full strength, and SHALL apply to static, animated and video backgrounds. Its default SHALL be full strength.

#### Scenario: Lowering blur

- **WHEN** the user lowers Background blur while a theme background is shown
- **THEN** the wallpaper becomes sharper behind the sidebar and the main column immediately

#### Scenario: No blur

- **WHEN** Background blur is at its minimum
- **THEN** the wallpaper is shown unblurred behind the app's tinted surfaces and text remains on the theme's tint

### Requirement: Background dim

The Background dim setting SHALL darken or lighten the wallpaper toward the theme's background colour, from no change up to 80 percent, and SHALL default to no change.

#### Scenario: Raising dim

- **WHEN** the user raises Background dim
- **THEN** the wallpaper moves toward the theme's background colour everywhere it shows

### Requirement: Playback speed

The Playback speed setting SHALL offer 0.5×, 0.75× and 1× for video backgrounds, default 1×, and SHALL take effect on a playing video without restarting it.

#### Scenario: Slower playback

- **WHEN** the user selects 0.5× while a video background is playing
- **THEN** the video continues from its current frame at half speed

### Requirement: Display settings are a client preference

The background display settings SHALL apply per client. They SHALL NOT be stored on a theme, sent with a published theme, or changed by an agent tool.

#### Scenario: Two clients, one published theme

- **WHEN** two clients show the same published theme and only one lowers Background blur
- **THEN** only that client's wallpaper becomes sharper

#### Scenario: Stored settings from before this change

- **WHEN** a client loads settings saved before these settings existed
- **THEN** each new setting takes its default
