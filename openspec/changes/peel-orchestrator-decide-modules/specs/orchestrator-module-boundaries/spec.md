## ADDED Requirements

### Requirement: Decide logic is organized by command family modules

Orchestration command decision logic SHALL be organized into command-family modules (or equivalent files) that the Orchestrator composes, rather than continuing to grow unbounded inside a single `makeOrchestrator` factory body.

#### Scenario: Adding or changing a thread mutation decision

- **WHEN** a maintainer changes decide behavior for a thread-mutation command family
- **THEN** the change lands in that family’s module
- **AND** Orchestrator wiring remains a composition/dispatch switch without re-embedding the family’s full decide body

### Requirement: Projection persist and query concerns are separable modules

Projection apply, canonical/window reads, shell projection, and recovery decoding SHALL be separable into distinct modules that share codecs/SQL helpers, without changing event apply semantics.

#### Scenario: Touching shell snapshot reads

- **WHEN** a maintainer changes shell snapshot read behavior
- **THEN** the change is localized to the shell projection module rather than requiring edits across unrelated apply and recovery code in one monolith file

### Requirement: Extracted facades do not become a second decide brain

Transport/MCP facades that re-export Orchestrator operations SHALL NOT accumulate new command decide logic; new decide behavior belongs in orchestration decide modules.

#### Scenario: New command decision

- **WHEN** a new server command needs decide logic
- **THEN** that logic is implemented in an orchestration decide module (composed by Orchestrator)
- **AND** not only as a wrapper method on a facade that delegates without owning the decision

### Requirement: Budget and coalesce machinery stays untouched by this peel

Live stream budgeting, live event coalescing, command-output hub bypass, and wire body-omission behavior MUST remain behaviorally unchanged by module peels in this change.

#### Scenario: Streaming turn after peel

- **WHEN** a streaming turn runs after decide modules are extracted
- **THEN** live coalescing and command-output bypass still prevent raw command output from flooding `turn-item.updated` event paths
