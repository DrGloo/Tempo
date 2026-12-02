## ADDED Requirements

### Requirement: Bundled background loops

Tempo SHALL ship a set of built-in video background loops with the app. They SHALL be available offline and SHALL NOT be fetched from any service outside the user's own Tempo install.

#### Scenario: Offline

- **WHEN** the user opens the gallery with no internet connection
- **THEN** every built-in loop is listed and can be chosen

### Requirement: Gallery in the background pickers

On web and desktop, the theme editor's background section and a published theme's background actions SHALL offer the gallery beside choosing a file. Choosing a loop SHALL set it as that theme's background exactly as if the same file had been picked, including replace and remove.

#### Scenario: Custom theme

- **WHEN** the user picks a gallery loop in the theme editor and saves
- **THEN** the loop is that theme's background on the device

#### Scenario: Published theme

- **WHEN** a permitted client picks a gallery loop for a published theme
- **THEN** the loop is uploaded and becomes the background for every client of that environment

#### Scenario: Remove

- **WHEN** the user removes a background that came from the gallery
- **THEN** the theme has no background

#### Scenario: Gallery does not animate

- **WHEN** the gallery is open
- **THEN** each loop is shown as a still thumbnail and nothing in the gallery plays

### Requirement: Offer to enable animation

When the user picks an animated image or a video as a background while Animate backgrounds is off, the picker SHALL say that the background will stay still and SHALL offer to turn the setting on.

#### Scenario: Picking a loop with animation off

- **WHEN** the user picks a gallery loop while Animate backgrounds is off
- **THEN** a note explains the background is still and offers a "Turn on" action

#### Scenario: Accepting the offer

- **WHEN** the user chooses "Turn on"
- **THEN** Animate backgrounds turns on and the background starts playing

#### Scenario: Animation already on

- **WHEN** the user picks an animated background while Animate backgrounds is on
- **THEN** no note is shown
