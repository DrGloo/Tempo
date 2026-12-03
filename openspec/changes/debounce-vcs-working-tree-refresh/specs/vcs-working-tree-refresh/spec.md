## ADDED Requirements

### Requirement: Index events do not eagerly compute branch change totals

When the VCS watcher observes index or working-tree churn, the server SHALL NOT immediately run merge-base Changes totals (untracked intent-to-add review index and merge-base numstat) unless a totals demand is active for that cwd.

#### Scenario: Agent edits many files mid-turn

- **WHEN** an agent writes files that update the git index repeatedly
- **THEN** the server debounces lightweight local status refresh
- **AND** does not run expensive Changes totals on every index event

### Requirement: Totals refresh on explicit or settled demand

The server SHALL compute branch/Changes totals when a subscribed client demands them for Source Control (or equivalent), when a configured idle/settle trigger fires, or when a turn ends while such demand remains—whichever policy the implementation selects among those allowed triggers.

#### Scenario: User opens Source Control during a quiet moment

- **WHEN** a client subscribes with Changes totals demand and the working tree is dirty
- **THEN** the server refreshes totals for that cwd

#### Scenario: Turn ends with Source Control subscribed

- **WHEN** a provider turn ends and a client still demands Changes totals for the cwd
- **THEN** the server schedules a totals refresh if the working tree was dirtied during the turn

### Requirement: HEAD changes still update branch presentation

Checkout and other HEAD moves SHALL continue to refresh branch identity for subscribers without waiting for the working-tree debounce window used for index churn.

#### Scenario: User switches branch

- **WHEN** HEAD moves to another branch
- **THEN** subscribed clients receive an updated branch presentation promptly
