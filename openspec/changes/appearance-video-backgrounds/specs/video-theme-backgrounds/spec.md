## ADDED Requirements

### Requirement: Video theme backgrounds are accepted

Theme backgrounds SHALL accept MP4 and WebM files of at most 64 MB wherever image backgrounds are accepted: the theme editor, published theme uploads from Settings, and a file saved beside a published theme. Image backgrounds SHALL keep their 16 MB limit. The server SHALL verify that an uploaded video's content matches its declared type before storing it.

#### Scenario: Video on a custom theme

- **WHEN** the user chooses a valid MP4 or WebM of at most 64 MB in the theme editor and saves
- **THEN** the video is stored as that theme's background on the device

#### Scenario: Video on a published theme

- **WHEN** a permitted client uploads a valid MP4 or WebM for a published theme
- **THEN** the server stores it beside the theme file, removes that theme's other background files, and publishes a new background revision

#### Scenario: Video saved beside a theme file

- **WHEN** a `<themeId>.mp4` or `<themeId>.webm` file of at most 64 MB is placed beside a published theme's file
- **THEN** clients receive it as that theme's background

#### Scenario: Video over the limit

- **WHEN** the user chooses a video larger than 64 MB
- **THEN** the client refuses it and says what the limit is

#### Scenario: Image limit is unchanged

- **WHEN** the user chooses an image larger than 16 MB
- **THEN** the client refuses it as before

#### Scenario: Content does not match the type

- **WHEN** an upload declared as MP4 or WebM does not contain that kind of video
- **THEN** the server refuses it and keeps any existing background

### Requirement: Video backgrounds are still unless enabled

While the Animate backgrounds setting is off, the client SHALL show a video background as a still poster frame and SHALL NOT decode or play the video.

#### Scenario: Setting off

- **WHEN** the active theme has a video background and the setting is off
- **THEN** the background shows a single still frame and does not move

#### Scenario: Poster cannot be produced

- **WHEN** the setting is off and the client cannot capture a still frame from the video
- **THEN** the client shows no background rather than playing the video

### Requirement: Video backgrounds play muted and looping when enabled

While the Animate backgrounds setting is on and no pause condition applies, the client SHALL play a video background behind the app, muted and looping, with no playback controls and without taking keyboard focus or pointer input.

#### Scenario: Turning the setting on

- **WHEN** the user turns the setting on while the active theme has a video background and Tempo is the focused, visible window
- **THEN** the video starts playing without a reload

#### Scenario: No sound

- **WHEN** a video background with an audio track is playing
- **THEN** no sound is produced

#### Scenario: Theme editor preview

- **WHEN** the user picks a video in the theme editor
- **THEN** the live preview plays or stays still under the same rules as a saved background, and the editor thumbnail shows the still frame

### Requirement: Video pauses and resumes in place

When a pause condition begins (OS reduced motion, hidden window or tab, unfocused window), a playing video background SHALL hold its current frame. When no pause condition applies, it SHALL continue from that frame.

#### Scenario: Window loses and regains focus

- **WHEN** the user switches to another application and back while a video background is playing
- **THEN** the video holds its frame while Tempo is unfocused and continues from the same frame afterwards

#### Scenario: Reduced motion

- **WHEN** the setting is on and the operating system's reduced-motion preference is enabled
- **THEN** the video background does not play

### Requirement: Video that cannot be played

When the client cannot play a video background, it SHALL show the poster frame if one exists and SHALL tell the user at pick time that this device cannot play the file.

#### Scenario: Unsupported codec when picking

- **WHEN** the user picks a video this device cannot decode
- **THEN** the editor reports that this device cannot play the video

#### Scenario: Unsupported codec on a published theme

- **WHEN** a client cannot decode a published theme's video
- **THEN** the client shows the poster frame, or no background if none could be made, and the rest of the app is unaffected

### Requirement: Theme CSS that places the image

When a theme's CSS places `var(--theme-background-image)` itself, the variable SHALL hold the video's poster frame and the client SHALL NOT show the video in its default position. A theme whose CSS styles the `[data-theme-background-video]` element SHALL receive that element to place.

#### Scenario: Theme places the variable

- **WHEN** the active theme's CSS uses `var(--theme-background-image)` and the background is a video
- **THEN** the theme shows the poster frame where its CSS places it and no video is shown

#### Scenario: Theme styles the video element

- **WHEN** the active theme's CSS styles `[data-theme-background-video]` and animation is enabled
- **THEN** the video element is present for the theme's CSS to place

### Requirement: Published videos are downloaded once per revision

A client SHALL keep a published theme's video on the device after downloading it and SHALL NOT download it again while the theme's background revision is unchanged. A new revision SHALL replace the kept copy, and copies for themes that are no longer published SHALL be removed.

#### Scenario: Second launch

- **WHEN** a client that already downloaded a published theme's video starts again and the revision is unchanged
- **THEN** the background appears without downloading the video again

#### Scenario: Background replaced

- **WHEN** the published theme's background changes
- **THEN** the client downloads the new file and discards the old copy

#### Scenario: Theme removed

- **WHEN** a published theme with a kept video is no longer published
- **THEN** the client removes its kept copy
