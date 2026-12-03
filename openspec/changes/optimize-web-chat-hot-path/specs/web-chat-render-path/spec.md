## ADDED Requirements

### Requirement: Streaming text stays outside ChatView

Streamed assistant text updates SHALL continue to update through the timeline’s quiet/live path and MUST NOT require ChatView to re-subscribe to full message text on every token.

#### Scenario: Assistant streams a long reply

- **WHEN** assistant text deltas arrive for the open thread
- **THEN** the timeline shows growing text
- **AND** ChatView does not depend on per-token full-text subscriptions for that growth

### Requirement: Common live tool updates avoid full timeline rebuild

When only live tool or live work-group presentation changes for an existing timeline structure, the web client SHALL update timeline rows through an incremental path rather than always recomputing the full derived row list.

#### Scenario: Tool progress while following the end

- **WHEN** a running tool’s display label or progress updates and no fold/compaction structure changes
- **THEN** the timeline updates without requiring a full `deriveMessagesTimelineRows` rebuild

### Requirement: Composer keystrokes do not resubscribe the whole draft tree

Composer prompt edits SHALL update through a narrow prompt subscription so unrelated draft fields (attachments, model picks, actions) are not forced to re-render solely because the prompt string changed.

#### Scenario: Typing in the composer

- **WHEN** the user types into the composer prompt
- **THEN** the prompt view updates
- **AND** components subscribed only to attachments or model selection do not re-render due to prompt identity alone

### Requirement: Draft persistence serializes dirty drafts, not the entire store by necessity

Persisting composer drafts SHALL be able to write only drafts that changed since the last successful persist (while preserving multi-tab merge safety).

#### Scenario: Debounced persist after typing

- **WHEN** the user types and the persist debounce fires
- **THEN** serialization work covers dirty draft keys rather than unconditionally rebuilding every draft record from a full-store capture
