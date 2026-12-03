## ADDED Requirements

### Requirement: Streaming text deltas are coalesced before orchestration ingestion

Provider adapters that stream assistant or reasoning text SHALL coalesce consecutive text deltas for the same streaming entity within a short time window before emitting orchestration update events, so high-frequency tokens do not each become a separate domain event.

#### Scenario: Burst of assistant text deltas

- **WHEN** an adapter receives many assistant text deltas for one streaming message within the coalesce window
- **THEN** orchestration receives a bounded number of text updates for that window rather than one event per delta
- **AND** the concatenated text after the final flush equals the full streamed content

#### Scenario: Flush before a structural boundary

- **WHEN** a tool call, permission request, or turn completion arrives while text is buffered
- **THEN** the adapter flushes buffered text before emitting the structural event

### Requirement: OpenCode and Cursor use shared coalescing

The OpenCode v1 adapter, OpenCode v2 adapter, and Cursor adapter SHALL use the shared provider-core text-delta coalescer (or an equivalent with the same window and flush rules) for assistant and reasoning streaming text.

#### Scenario: OpenCode streaming reply

- **WHEN** OpenCode streams an assistant reply as many part deltas
- **THEN** emits into orchestration are coalesced under the shared rules

#### Scenario: Cursor streaming thinking and text

- **WHEN** Cursor streams thinking-delta and text-delta events
- **THEN** each streaming entity is coalesced independently under the shared rules

### Requirement: Coalescing preserves first-token visibility within the window

The coalescer SHALL emit the first buffered update for an entity within the configured coalesce window so replies do not appear stalled beyond that bound under normal scheduling.

#### Scenario: First token of a reply

- **WHEN** the first text delta for a new streaming assistant message arrives
- **THEN** a corresponding orchestration update is emitted within the coalesce window
