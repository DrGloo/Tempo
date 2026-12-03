## ADDED Requirements

### Requirement: Preview snapshots single-flight per page

Concurrent automation snapshot requests for the same preview page SHALL share in-flight capture work or queue behind it rather than overlapping full CDP + screenshot + aria captures unboundedly.

#### Scenario: Two observers snapshot at once

- **WHEN** two snapshot requests start for the same page while one capture is running
- **THEN** the server does not run two full overlapping heavy captures concurrently for that page

### Requirement: Storage cleanup does not hold workspace leases across full tree measures

Worktree size/eligibility measurement SHALL NOT hold the workspace lease for the entire tree walk. The lease MAY be taken around destructive remove operations only.

#### Scenario: Measuring a large orphaned worktree

- **WHEN** hourly cleanup measures a large worktree
- **THEN** provider startup waiting on the workspace lease is not blocked for the duration of the full measure walk

### Requirement: Terminal output delivery is session-scoped

Terminal output events SHALL be delivered to listeners interested in that terminal/session without requiring every global listener to filter every chunk from every session.

#### Scenario: Many terminals active

- **WHEN** multiple terminals emit output concurrently
- **THEN** each chunk is published on a session-scoped path rather than only through a single global listener set that every subscriber must filter

### Requirement: MCP defaults avoid eager heavy forge and full tool dumps when deferred listing is available

Where deferred tool listing is supported, provider-facing MCP sessions SHOULD list a deferred/search-oriented surface by default rather than always dumping the full tool catalog. `pull_request_read` SHALL NOT fetch activity or diff sections unless the caller includes them.

#### Scenario: pull_request_read without include

- **WHEN** an agent calls `pull_request_read` without requesting activity or diff
- **THEN** the handler returns detail needed for the default read
- **AND** does not perform the activity or diff forge fetches
