# auto-turn-resilience Specification

## Purpose

Recover once from a confirmed refusal before any work starts, preserving the user’s input, authority and single logical outcome.

## Requirements

### Requirement: One safe alternative for a rejected lead

Tempo SHALL allow at most one automatic replacement for a new Auto lead whose adapter confirms rejection before acceptance due to quota or temporary unavailability. It MUST preserve message identity, context, attachments, workspace, interaction constraints and permission ceilings, exclude the failed instance and recheck eligibility before dispatch.

#### Scenario: Rejection with another eligible account

- **WHEN** the first instance confirms a quota rejection before work and a compatible second instance is available
- **THEN** Tempo links one replacement to the original turn and shows the switch and reason without adding another user message

#### Scenario: Execution is uncertain

- **WHEN** a connection drops without confirmation of rejection, work has appeared, or required context cannot transfer
- **THEN** Tempo surfaces the failure without automatically switching providers

#### Scenario: Two failures

- **WHEN** the replacement is also rejected
- **THEN** Tempo records both attempts and offers manual recovery without another automatic start

### Requirement: Recovery is durable and cancellable

Tempo MUST serialize recovery with Stop, command replay and usage-limit timers. Manual sends, steering, native continuations and explicitly pinned targets SHALL remain outside lead failover.

#### Scenario: Duplicate delivery after restart

- **WHEN** a recovery effect is redelivered while a timer for the original run is due
- **THEN** only one recovery owner can dispatch and a replacement with uncertain dispatch status is never resent

#### Scenario: Stop or changed intent

- **WHEN** the user stops, leaves Auto or excludes the only alternative before dispatch
- **THEN** the pending replacement does not start and its claim settles

#### Scenario: No alternative

- **WHEN** an initial rejection has no compatible replacement
- **THEN** the original failure and ordinary limit recovery options remain available

#### Scenario: Manual or active session

- **WHEN** a manual run fails or a user steers a running Auto session
- **THEN** the new lead recovery mechanism starts no replacement

### Requirement: Fence external dispatch and settle once

Tempo MUST reserve recovery durably before releasing queued work, exclude known credential peers of the failed instance, and recheck authority and input identity before the external start. It SHALL expose one logical outcome across retries, schedules and notifications.

#### Scenario: Shared quota

- **WHEN** the best alternative shares the failed account's credential and a separate eligible account exists
- **THEN** Auto skips the credential peer and considers the separate account

#### Scenario: Revocation or lost input

- **WHEN** the caller loses authority, the workspace changes, the thread is deleted or original attachment content becomes unavailable before replacement
- **THEN** no replacement is sent and no broader runtime or linked environment is substituted

#### Scenario: Crash during provider dispatch

- **WHEN** a durable dispatch fence exists but the provider's acknowledgement was lost
- **THEN** restart reconciles the attempt or reports uncertainty without resending it

#### Scenario: Stop after dispatch

- **WHEN** Stop arrives after the replacement is committed to external dispatch
- **THEN** ordinary interruption applies and no second replacement or automatic resume occurs

#### Scenario: Scheduled task with a queued follow-up

- **WHEN** a scheduled lead is rejected and its replacement succeeds
- **THEN** downstream consumers see one successful logical outcome and the queued message runs once after settlement
