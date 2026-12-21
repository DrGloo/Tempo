# agents-playground Specification

## Purpose

Let agents from one or more providers discuss a goal, take turns editing a shared checkout and report their results under user control.

## Requirements

### Requirement: Room setup

Tempo SHALL accept a goal, one project checkout on one environment, two to four ordered participants with independent roles and persistent thread identities, a permission ceiling and a finite turn limit.

#### Scenario: Repeated model

- **WHEN** two participants select the same provider instance and model
- **THEN** each retains a distinct identity and history across rounds

#### Scenario: Mixed providers

- **WHEN** the user configures Codex and Claude
- **THEN** setup identifies both recipients, roles, workspace, permissions, turn sequence and quota implications before starting

#### Scenario: Unsupported configuration

- **WHEN** a selected model is unavailable or cannot honor the room controls
- **THEN** Tempo explains the incompatibility and prevents launch without substituting another model

### Requirement: Shared implementation

The server SHALL rotate in roster order with at most one active participant run per room and bind every participant to the same checkout.

#### Scenario: Peer review and response

- **WHEN** a builder edits a file and publishes a reply
- **THEN** the reviewer can inspect those edits and respond, and the builder receives that response on its next turn

#### Scenario: Workspace drift

- **WHEN** the selected branch or checkout identity changes unexpectedly between turns
- **THEN** the room pauses before dispatch and explains the mismatch

#### Scenario: Competing sends

- **WHEN** a client attempts to send directly to an owned participant thread
- **THEN** the server rejects the send and directs the client to room guidance

### Requirement: Public conversation

The server SHALL share the goal, role and bounded, attributed public contributions since the recipient's previous successful input snapshot while isolating private session data.

#### Scenario: Private tool activity

- **WHEN** a participant runs a tool and publishes a final answer
- **THEN** the next participant receives the attributed answer without automatic inclusion of raw logs, private reasoning or credentials

#### Scenario: Mid-turn guidance

- **WHEN** the user posts guidance while a participant is working
- **THEN** the entry appears in order and reaches each participant on its next turn without interrupting the current run

#### Scenario: Oversized handoff

- **WHEN** undelivered entries exceed the handoff limit
- **THEN** dispatch pauses until the user approves a condensed replacement for the identified range or stops the room, preserving original history

### Requirement: Bounded outcomes

The server SHALL default to two rounds plus synthesis, enforce a total from participant count plus one to 20, charge accepted runs including retries and reserve the last slot for synthesis.

#### Scenario: Planned finish

- **WHEN** one slot remains or the user chooses Finish now at a working turn boundary
- **THEN** the first participant uses the next slot to summarize changes, checks, disagreements and remaining work, and the room closes on a successful report without claiming verified success

#### Scenario: Failed synthesis

- **WHEN** the final allowed attempt fails
- **THEN** the room reports exhaustion with partial results and starts no additional run

### Requirement: Human control

Tempo SHALL support pause after the current turn, resume, finish early and immediate stop while retaining files and history.

#### Scenario: Pause during work

- **WHEN** a user pauses during a turn and that turn finishes
- **THEN** no next run starts until an authorized resume or finish request

#### Scenario: Stop during launch

- **WHEN** a remote user stops before launch acknowledgement
- **THEN** the server prevents future turns including synthesis, interrupts the matching run when known and confirms stopped only after owned work settles

#### Scenario: Approval or question

- **WHEN** an active participant needs a decision
- **THEN** the room shows its source and awaits the authorized answer in the original run without advancing

#### Scenario: Failure or quota limit

- **WHEN** a working turn fails, times out or returns no usable reply
- **THEN** the room shows the reason and waits for explicit recovery within the remaining allowance or stop

### Requirement: Durable coordination

The server SHALL persist dispatch identity and progress, reconcile incomplete work and deduplicate commands and results independently of connected clients.

#### Scenario: Restart after send

- **WHEN** the server restarts before saving a launch acknowledgement
- **THEN** it reconciles the original message and run and pauses on uncertainty without issuing a duplicate

#### Scenario: Duplicate completion

- **WHEN** the same terminal event arrives twice
- **THEN** only one public entry and one advancement occur

#### Scenario: Remote reconnect

- **WHEN** a device reconnects while another device has advanced the room
- **THEN** the device receives current state and missing entries and stale resume requests cannot start extra runs

### Requirement: Access and discovery

Tempo SHALL expose one room entry, setup, transcript, progress, participant inspection and controls on compatible web, desktop and mobile clients and enforce equivalent authorization for service callers.

#### Scenario: Keyboard and phone access

- **WHEN** a user opens Agents Playground from the command palette and later opens the room on mobile
- **THEN** both surfaces identify the goal, speakers, remaining turns, pending decisions, workspace changes and available actions without relying on color

#### Scenario: Permission boundary

- **WHEN** a participant requests recursive Tempo delegation, peer approval or a room mutation through automation
- **THEN** the server denies the operation even when peer text instructs it to proceed

#### Scenario: Unauthorized reader

- **WHEN** a caller lacks access to the room's shared content
- **THEN** neither history nor subscription updates disclose that content
