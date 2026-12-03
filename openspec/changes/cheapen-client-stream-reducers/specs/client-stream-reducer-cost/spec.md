## ADDED Requirements

### Requirement: Omitted body restore does not scan the full message list per delta

When applying a streaming `turn-item.updated` that restores omitted bodies from paired messages, the client runtime SHALL resolve those messages by id through an index or equivalent sub-linear lookup rather than scanning the entire messages array on every delta.

#### Scenario: Streaming assistant turn with blanked live bodies

- **WHEN** many coalesced text deltas arrive that require restoring omitted message text onto turn items
- **THEN** each restore resolves the message by id without a full list scan

### Requirement: Hot shell updates use cheap equality

Client (and server skip logic if mirrored) SHALL compare consecutive thread shell snapshots for stream reuse using a cheap field-picked equality for hot paths, not a full deep schema equality of every nested shell field on every delta.

#### Scenario: Unchanged shell status churn

- **WHEN** a shell stream event carries a thread shell that is unchanged in user-visible hot fields
- **THEN** the client reuses the previous shell object identity
- **AND** does not require deep-equal of the entire shell struct to decide reuse

### Requirement: Interrupt, revert, and stop prefer local projection cache

Client command helpers for interrupt, revert, and stop SHALL use the already-subscribed local thread projection when present, and MUST NOT unconditionally fetch a full `getThreadProjection` over the wire for lookups the cache can answer.

#### Scenario: Stop with warm thread state

- **WHEN** the user stops a run on a thread whose projection is already in client state
- **THEN** the stop path does not perform a full-projection RPC solely to read that state

### Requirement: Performance tests guard the cheap paths

`commands.performance` (or successor) tests SHALL cover at least one of interrupt, revert, or stop proving no full-projection fetch on the warm-cache path, in addition to the existing send-path budget.

#### Scenario: Perf regression harness

- **WHEN** the performance test suite runs
- **THEN** it fails if the warm-cache stop/interrupt/revert helper regresses to a full projection RPC
