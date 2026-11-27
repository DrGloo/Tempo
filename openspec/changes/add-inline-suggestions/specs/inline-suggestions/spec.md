## ADDED Requirements

### Requirement: Inline suggestions are off by default

The system SHALL provide an `inlineSuggestionsEnabled` server setting that defaults to `false`. While it is `false`, the File Editor MUST NOT request, cache, or render inline suggestions.

#### Scenario: Fresh install

- **WHEN** a user opens a file for editing on an environment with default settings
- **THEN** no prediction request is sent and no ghost text appears

#### Scenario: Turning the setting off while editing

- **WHEN** the setting changes from on to off while a suggestion is visible
- **THEN** the suggestion is removed and any request in flight is cancelled

### Requirement: Settings toggle

The system SHALL show an inline suggestions toggle in Settings → Labs, marked as scoped to the environment, that reads and writes `inlineSuggestionsEnabled`. The toggle SHALL be findable through settings search.

#### Scenario: Enabling

- **WHEN** a user turns the toggle on
- **THEN** the setting is saved on that environment's server and open file editors connected to it start offering suggestions without a reload

#### Scenario: Remote client

- **WHEN** a user connected over LAN, Tailscale, or SSH changes the toggle
- **THEN** the change applies to the environment they are connected to, the same as for a local client

### Requirement: Model selection for inline suggestions

The system SHALL provide an `inlineSuggestionsModelSelection` setting, editable alongside the other text tasks in Text Generators settings. Only text generator models SHALL be selectable for it.

#### Scenario: Picking a model

- **WHEN** a user picks a text generator model for inline suggestions
- **THEN** later suggestions on that environment use that model

#### Scenario: Enabled with no model selected

- **WHEN** the toggle is on and no text generator model is selected for inline suggestions
- **THEN** the Labs row tells the user to choose a model and links to Text Generators settings, and the editor offers no suggestions

### Requirement: Suggestions appear after a typing pause

With the feature enabled and a model selected, the File Editor SHALL request a suggestion after the user pauses typing or moves a single caret in an editable file, and SHALL render the result inline as ghost text, including insertions inside a line and replacements of nearby lines.

#### Scenario: Completion at the caret

- **WHEN** the user pauses after typing part of a statement
- **THEN** the predicted remainder appears as ghost text at the caret

#### Scenario: Nearby edit

- **WHEN** the user renames a symbol and pauses, and the model predicts the matching change a few lines below
- **THEN** the affected text below is shown as a proposed replacement

#### Scenario: No change predicted

- **WHEN** the model predicts no change
- **THEN** nothing is rendered

#### Scenario: Read-only view

- **WHEN** a file is shown without editing enabled
- **THEN** no prediction request is sent

### Requirement: Accepting a suggestion

Pressing Tab while a suggestion is visible SHALL apply all of its edits as one undo step and move the caret to the predicted position. With no suggestion visible, Tab SHALL keep its normal behavior.

#### Scenario: Accept

- **WHEN** a suggestion is visible and the user presses Tab
- **THEN** the edits are applied, the caret moves to the predicted position, and a single undo restores the previous text

#### Scenario: Tab without a suggestion

- **WHEN** no suggestion is visible and the user presses Tab
- **THEN** the editor indents as it does today

### Requirement: Dismissing a suggestion

Pressing Escape while a suggestion is visible SHALL remove the suggestion and keep focus and caret position in the editor. Pressing Escape with no suggestion visible SHALL behave as it does today.

#### Scenario: First Escape

- **WHEN** a suggestion is visible and the user presses Escape
- **THEN** the suggestion disappears, the editor stays focused, and the caret does not move

#### Scenario: Second Escape

- **WHEN** no suggestion is visible and the user presses Escape in the focused editor
- **THEN** the selection clears and the editor blurs, as today

### Requirement: Typing through a suggestion

When the user types text that matches the start of the visible suggestion, the editor SHALL keep showing the remainder without waiting for a new model response. When the typed text diverges, the suggestion SHALL be discarded and a new request made after the usual pause.

#### Scenario: Matching keystrokes

- **WHEN** the suggestion is `oo()` after `f` and the user types `o`
- **THEN** the suggestion immediately becomes `o()` with no request sent

#### Scenario: Diverging keystroke

- **WHEN** the user types a character that does not match the suggestion
- **THEN** the suggestion is removed and a fresh request follows the next pause

### Requirement: Stale responses are never shown

A response SHALL be rendered only if the document version and caret it was requested for are still current, or it can be narrowed to the current text by the typing-through rule.

#### Scenario: Edit while a request is in flight

- **WHEN** the user makes an unrelated edit before the response arrives
- **THEN** the request is cancelled and its response, if it still arrives, is ignored

### Requirement: Recent edits across files inform suggestions

The editor SHALL keep a bounded, in-memory list of the user's recent edits per workspace and include it in prediction requests, so edits made in one file are available when predicting in another. The list MUST NOT be persisted and MUST NOT include edits from excluded files.

#### Scenario: Switching files

- **WHEN** the user changes a type in one file, opens a file that uses it, and pauses at the usage
- **THEN** the request for the second file includes the edit from the first

#### Scenario: Bounded history

- **WHEN** more edits are made than the list holds
- **THEN** the oldest entries are dropped

### Requirement: Sensitive files are excluded

The editor MUST NOT request suggestions for files that commonly hold secrets, including `.env` and `.env.*`, private key and certificate files, and files whose names mark them as credentials or secrets.

#### Scenario: Editing a .env file

- **WHEN** the user edits `.env.local` with the feature enabled
- **THEN** no prediction request is sent and no suggestion appears

### Requirement: Failures stay quiet

A failed, timed-out, or rate-limited prediction MUST NOT show a toast, dialog, or error state in the editor, and MUST NOT block typing.

#### Scenario: Model unavailable

- **WHEN** the selected text generator is unreachable
- **THEN** typing continues normally and no suggestion appears
