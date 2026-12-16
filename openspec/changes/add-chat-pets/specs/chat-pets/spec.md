## ADDED Requirements

### Requirement: Optional companion in chat

Tempo SHALL offer a searchable Chat pet setting in Appearance on web, Electron and React Native. A user MAY enable one pet at a time on the active editable chat composer. The default SHALL be off.

#### Scenario: Existing installation

- **WHEN** a user opens chat without stored pet preferences
- **THEN** no pet, reserved space or pet activity subscription exists
- **AND** the existing Scout icon and its automatic reactions retain their settings

#### Scenario: Choose a pet

- **WHEN** a user enables the pet and selects Rascal
- **THEN** Rascal appears above the active input, including on an unsent draft
- **AND** a read-only chat, background pane or unrelated text field displays no pet

#### Scenario: Hide and recall

- **WHEN** a user temporarily hides the pet from its menu
- **THEN** the pet disappears until recalled through Appearance or the window is reopened
- **AND** web and desktop also offer show, hide, recall and customization through the command palette and bindable commands without reserving editor shortcuts

#### Scenario: Disable

- **WHEN** a user disables the pet and restarts Tempo
- **THEN** it remains absent and retains its appearance for the next enable

### Requirement: Independent customization

The pet menu and Appearance SHALL support Scout and Rascal, mint, sky, lilac, peach and midnight palettes, size, placement reset, automatic reactions and reduced motion. Choices SHALL persist locally and independently of app branding.

#### Scenario: Resize and reset

- **WHEN** the user grows or shrinks a pet
- **THEN** the requested size changes in 20 percentage point steps between 60% and 140% and Reset size returns to 100%
- **AND** the actual display size fits the available space without losing the requested preference

#### Scenario: Restore defaults

- **WHEN** the user resets all pet preferences
- **THEN** the pet is disabled with Scout, mint, 100% size, right-side placement, automatic reactions on, system motion and no equipped accessory
- **AND** earned rewards, icon settings, favicon, Dock and launcher icons are unchanged

#### Scenario: Settings survive updates

- **WHEN** stored choices include an invalid pet name and a valid color
- **THEN** the client uses Scout and retains the valid color without preventing chat startup

### Requirement: Reactions follow the visible conversation

With automatic reactions enabled, the pet SHALL reflect only the active environment and thread. A request for input SHALL take priority over waiting, work, results, typing and play. Existing agent controls SHALL remain authoritative.

#### Scenario: Concurrent agents

- **WHEN** the displayed thread is working while another environment requests approval
- **THEN** the pet indicates work until this thread itself needs input
- **AND** an explicit wait on a background task has a distinct waiting pose

#### Scenario: Input interrupts play

- **WHEN** an approval or question arrives while the pet is playing
- **THEN** the pet immediately signals attention until the request clears
- **AND** interacting with the pet cannot accept, deny, dismiss or submit the request

#### Scenario: Successful and failed runs

- **WHEN** a visible connected run observed active finishes successfully or fails
- **THEN** the pet shows the corresponding success or failure pose for up to four seconds
- **AND** new work, input requests or a fresh edit supersede the result

#### Scenario: No stale results

- **WHEN** the user opens history, switches threads, cancels, disconnects or returns after a hidden run completed
- **THEN** no result animation or reward is triggered by that transition
- **AND** a disconnected pet is neutral until current state is available

#### Scenario: Typing and sleep

- **WHEN** a user edits an otherwise idle draft
- **THEN** the pet types until 900 ms after the last edit and sleeps after 20 seconds at rest
- **AND** a new edit, direct interaction or run wakes it without changing the draft

#### Scenario: Automatic reactions off

- **WHEN** a user turns off automatic pet reactions
- **THEN** changes in typing, inactivity and run state leave the pet at rest, with direct play still available
- **AND** toggling Scout icon reactions has no effect on the pet

### Requirement: Play and movement

The pet SHALL support equivalent pointer, touch and focused keyboard interaction. Its movement SHALL be bounded and recoverable without affecting the composer.

#### Scenario: Gaze and affection

- **WHEN** the pointer moves near a resting pet and the user clicks, taps or presses Enter or Space on it
- **THEN** the pet looks toward the pointer where available and plays one of at least three short reactions, including hearts, a wave and a musical note
- **AND** consecutive activations avoid repeating the same reaction

#### Scenario: Drag, throw and recover

- **WHEN** the user drags, flicks or drops the pet beyond its safe area
- **THEN** it follows the gesture, settles along the edge or briefly reappears on the perch after an out-of-bounds drop
- **AND** cancellation restores the previous safe position and releases capture without submitting text or attaching files

#### Scenario: Keyboard and menu access

- **WHEN** the pet has keyboard focus
- **THEN** Left and Right hop, Shift with either arrow throws, rapid reversals trigger a short dizzy reaction, and the context menu offers movement and reset
- **AND** Escape returns focus to the composer, where the same editing keys retain their normal behavior
- **AND** touch long press and native accessibility actions provide equivalent menu access

#### Scenario: Layout changes

- **WHEN** the composer resizes, suggestions appear, an approval opens or the software keyboard moves
- **THEN** the pet stays within usable space or yields temporarily, preserving text, selection, scroll position and access to all controls
- **AND** its saved relative position is restored when space returns

### Requirement: Local accessory collection

The client SHALL award a heart pin for first direct play, a scarf for first completed move and a star for first observed successful run while reactions are enabled. Awards SHALL be local, idempotent and shared by both pets.

#### Scenario: Earn and equip

- **WHEN** a user completes a qualifying action for the first time
- **THEN** a brief star cue appears when safe and the collection shows the earned accessory
- **AND** a repeat action grants no duplicate or repeated cue
- **AND** the user can inspect unlock conditions and equip, replace or remove one accessory through the menu or Appearance

#### Scenario: Clear progress

- **WHEN** the user confirms clearing rewards
- **THEN** all three items return to locked and the worn item is removed without changing other preferences

### Requirement: Accessible and efficient operation

The pet SHALL respect system and explicit reduced motion, remain accessible without gestures and use only local, bounded rendering and existing client state.

#### Scenario: Reduced motion

- **WHEN** reduced motion is requested by either the device or the user
- **THEN** gaze tracking, spinning, bouncing, flight and animated effects are replaced by static cues and instant placement
- **AND** the labeled control has visible keyboard focus and accessible actions, with no per-keystroke announcements

#### Scenario: Work stops

- **WHEN** an animation finishes or the pet is at rest
- **THEN** no continuous animation or frame loop remains and each movement finishes within two seconds
- **AND** hiding, disabling, unmounting or suspending the view cancels pet timers, listeners and pending effects

#### Scenario: Remote client

- **WHEN** using a local, LAN, Tailscale or SSH connection with any supported provider
- **THEN** the pet uses existing chat state and bundled assets with no additional RPCs, network requests, telemetry or prompt inspection
- **AND** play and preference changes remain local to the client
