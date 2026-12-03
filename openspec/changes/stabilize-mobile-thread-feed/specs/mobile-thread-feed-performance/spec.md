## ADDED Requirements

### Requirement: Feed extraData identity stays stable across unrelated renders

The mobile thread feed SHALL NOT pass a newly allocated `extraData` object on every parent render when none of the list-invalidation inputs changed.

#### Scenario: Parent re-render with unchanged feed inputs

- **WHEN** `ThreadDetailScreen` re-renders for keyboard inset math but feed invalidation inputs are unchanged
- **THEN** LegendList `extraData` identity remains stable so visible rows are not force-refreshed

### Requirement: Row presentation is derived before the cell renderer

Message and work rows SHALL receive presentation fields computed in the feed presentation/pass, and the cell renderer MUST NOT re-resolve the full user-message presentation solely to choose an item type or render the same row.

#### Scenario: Rendering a user message row

- **WHEN** the feed renders a user message entry
- **THEN** `getItemType` and the row component use precomputed presentation/type inputs rather than each calling the full presentation resolver independently

### Requirement: Assistant meta flags come from presentation rows

Whether an assistant row shows terminal meta SHALL be determined when building feed presentation rows, not by rescanning the entire feed inside each list render solely to populate `extraData`.

#### Scenario: Turn settles

- **WHEN** a turn settles and assistant meta should appear
- **THEN** affected rows update because presentation/row identity reflects meta visibility

### Requirement: Shared projection for overlapping web/mobile rules

Fold visibility, live activity row presence, and compaction hiding rules that already match between web and mobile SHALL be implementable from a shared client-runtime helper so the two surfaces do not diverge accidentally.

#### Scenario: Live activity row

- **WHEN** a thread has unsettled live work that both surfaces show as a live activity row
- **THEN** both derive that presence from the shared projection rules
