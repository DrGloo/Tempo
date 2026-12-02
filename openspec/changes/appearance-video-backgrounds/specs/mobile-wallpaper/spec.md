## ADDED Requirements

### Requirement: Device-local wallpaper

Mobile Appearance SHALL let the user choose a wallpaper from the device's photo library (a photo or a video of at most 64 MB) or from the built-in gallery, replace it, and remove it. The wallpaper SHALL be stored on the device, SHALL apply whichever mobile theme is active, and SHALL NOT be sent to a Tempo server or any other service.

#### Scenario: Choose a photo

- **WHEN** the user picks a photo in Appearance → Wallpaper
- **THEN** the photo is shown as the wallpaper and is still shown after the app restarts

#### Scenario: Choose a gallery loop

- **WHEN** the user picks a built-in loop
- **THEN** it becomes the wallpaper

#### Scenario: Remove

- **WHEN** the user removes the wallpaper
- **THEN** the app looks as it did with no wallpaper and the stored file is deleted

#### Scenario: Changing theme

- **WHEN** the user selects a different mobile theme while a wallpaper is set
- **THEN** the wallpaper stays

#### Scenario: Offline and disconnected

- **WHEN** the device has no connection to any Tempo server
- **THEN** the wallpaper is still shown

#### Scenario: Video over the limit

- **WHEN** the user picks a video larger than 64 MB
- **THEN** the app refuses it and says what the limit is

### Requirement: Where the wallpaper shows

The wallpaper SHALL be shown behind the home thread list and behind the conversation, under a scrim of the active theme's canvas colour so text stays readable. Other screens and native views, including settings, sheets, the terminal and the composer, SHALL remain opaque.

#### Scenario: Home and thread

- **WHEN** a wallpaper is set and the user views the home list or a conversation
- **THEN** the wallpaper is visible behind the content

#### Scenario: Wide layout

- **WHEN** the list and the conversation are shown side by side
- **THEN** one continuous wallpaper is shown behind both

#### Scenario: Settings

- **WHEN** the user opens settings while a wallpaper is set
- **THEN** settings is shown on its normal opaque background

#### Scenario: Dim

- **WHEN** the user raises the Wallpaper dim setting
- **THEN** the scrim becomes more opaque on the home list and the conversation

### Requirement: Wallpaper animation is opt-in on mobile

Mobile Appearance SHALL offer an Animate wallpaper switch that is off by default. While it is off, an animated image or video wallpaper SHALL be shown as a still frame.

#### Scenario: Default

- **WHEN** the user sets a video wallpaper without changing the switch
- **THEN** the wallpaper shows a still frame

#### Scenario: Turning it on

- **WHEN** the user turns Animate wallpaper on while viewing the app
- **THEN** the wallpaper starts playing, muted

#### Scenario: Other audio keeps playing

- **WHEN** a video wallpaper starts playing while the device is playing music
- **THEN** the music is not interrupted

### Requirement: Automatic pause on mobile

Even with Animate wallpaper on, the wallpaper SHALL NOT play while the operating system requests reduced motion, while Low Power Mode or battery saver is on, while the app is in the background, or on a screen that is not the one in view. A video wallpaper SHALL continue from the frame it paused on.

#### Scenario: Reduce Motion

- **WHEN** the device's Reduce Motion setting is on
- **THEN** the wallpaper shows a still frame

#### Scenario: Low Power Mode

- **WHEN** the device enters Low Power Mode while the wallpaper is playing
- **THEN** the wallpaper stops and resumes when Low Power Mode ends

#### Scenario: App backgrounded

- **WHEN** the user leaves the app and returns
- **THEN** the wallpaper does not play while the app is in the background and continues when it returns

#### Scenario: Covered screen

- **WHEN** the user opens settings over the home list
- **THEN** the home list's wallpaper is not playing while it is covered
