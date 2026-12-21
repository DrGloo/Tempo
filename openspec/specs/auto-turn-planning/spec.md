# auto-turn-planning Specification

## Purpose

Choose an eligible model, supported reasoning effort and review workflow for each new Auto turn while preserving useful conversation context.

## Requirements

### Requirement: Plan at controllable boundaries

Tempo SHALL evaluate reasoning, code generation, debugging and tool-use demand locally for each new Auto lead turn and Auto delegation. It MUST filter by current eligibility before matching known capability strengths, fall back to tier and existing policy when metadata is missing, and choose only advertised effort options per role.

#### Scenario: Routine inspection versus diagnosis

- **WHEN** one request asks to inspect many files and another asks to diagnose an intermittent failure with repeated failing checks
- **THEN** the first can have high tool demand without deep reasoning and the second raises debugging demand and favors a capable debugger

#### Scenario: Mixed work

- **WHEN** a cross-package implementation requires design and substantial code generation
- **THEN** the plan considers both requirements and favors a qualified model with smaller capability gaps over a model strong only in generation

#### Scenario: Missing metadata

- **WHEN** only eligible models with unknown dimensions and no advertised effort options remain
- **THEN** Auto uses the existing tier and policy fallback, marks unknown dimensions and sends no invented effort option

#### Scenario: Provider-owned steps

- **WHEN** a running CLI reads files, executes tests or receives steering
- **THEN** Tempo neither reroutes the active session nor invokes a classifier or helper solely because of that activity

### Requirement: Preserve conversation ownership

Tempo SHALL prefer the exact eligible root instance, model and resumable session across turns and preserve the previous workflow among equally useful plans. It MUST account for history size and available cache evidence, keep changing guidance outside the stable prefix where supported and record a reason for keeping or switching the root. A helper MUST NOT inherit ownership.

#### Scenario: Routine work after critique

- **WHEN** an eligible root with long warm history receives a trivial import fix after a complex critique
- **THEN** it keeps the conversation, uses Single and lowers effort if supported without invalidating the session

#### Scenario: Localized bottleneck

- **WHEN** a warm session encounters a capability gap a scoped helper can address
- **THEN** the root retains ownership, the helper receives only focused material and the root verifies the result

#### Scenario: Material change at a boundary

- **WHEN** a new turn after compaction has short history, no warm evidence and a materially better eligible model for changed demand
- **THEN** Auto can transfer supported context and records the capability gain and boundary behind the switch

#### Scenario: Unknown usage

- **WHEN** cache signals are absent or stale and a capable incumbent faces a small quota score change
- **THEN** Auto keeps the incumbent without reporting a cache hit or a savings estimate

#### Scenario: Hard eligibility loss

- **WHEN** the owner becomes unavailable or excluded and equivalent context cannot safely transfer
- **THEN** Auto blocks with a reason instead of sending an incomplete conversation

#### Scenario: Fresh context

- **WHEN** the user requests fresh context
- **THEN** Auto ranks eligible plans without the previous session preference

### Requirement: Respect dispatch identity and policy

Tempo SHALL preserve existing first-dispatch and new-turn eligibility, resolve thread policy before project and server defaults, and make deterministic decisions from one snapshot. Hard constraints MUST precede preference scoring. Replaying the same command MUST reuse its committed decision.

#### Scenario: Queued turn becomes ineligible

- **WHEN** a queued Auto dispatch reaches the front after its chosen model has been excluded
- **THEN** the server blocks without sending, preserves the user message and permits a new decision on a fresh send

#### Scenario: A continuation resembles a new prompt

- **WHEN** a notification, native continuation, delegated completion or inherited fork session contains high-demand language
- **THEN** the existing session rules apply and no independent lead workflow is created

#### Scenario: Sparse capabilities and a tie

- **WHEN** a model omits one requested strength and another omits a required tool
- **THEN** the first gets an explicitly estimated fallback for that dimension, the second is filtered and repeated ranking of the same snapshot is stable

#### Scenario: Policy and options change

- **WHEN** a thread overrides a project policy and an eligible model switch makes the previous effort setting invalid
- **THEN** the thread policy governs the new plan and only supported options reach the adapter

### Requirement: Use attributable cache evidence

Tempo MUST scope cache observations to a completed matching root session and actual model. Missing or invalid evidence SHALL remain unknown. Soft preferences MUST NOT block an otherwise eligible root without a viable transfer.

#### Scenario: Provider substitution or reset

- **WHEN** the provider reports a different model, the prefix changes or compaction resets the session
- **THEN** the prior cache observation cannot justify retaining or switching the root

#### Scenario: Expired cache with long history

- **WHEN** the cache has expired but the conversation remains long
- **THEN** the router removes the warm advantage and still accounts for resending history

#### Scenario: Scarce yet usable owner

- **WHEN** the owner has low remaining quota and no alternative can receive equivalent context
- **THEN** Auto retains the eligible owner with a scarcity reason until a hard limit applies

### Requirement: Route by task intent before short phrasing

Auto SHALL prioritize explicit root-cause diagnosis and high-risk investigation over short question and inspection shortcuts.

#### Scenario: Short investigation

- **WHEN** a user asks what caused a production incident or requests inspection of a distributed migration for data loss
- **THEN** Auto assigns deep demand

#### Scenario: Routine navigation

- **WHEN** a user asks where the authentication middleware is
- **THEN** Auto assigns light demand

### Requirement: Avoid equivalent cross-provider replacements

Auto SHALL prefer an eligible replacement on the verified incumbent instance over another instance when capability fit and policy score tie, ahead of default flags and catalog order.

#### Scenario: Equivalent upgrade

- **WHEN** a fast lead needs a frontier upgrade with equally ranked local and external candidates
- **THEN** Auto selects the frontier model on the current instance

#### Scenario: Better external candidate

- **WHEN** the external model has a smaller measured capability gap and an upgrade is warranted
- **THEN** the instance tie-break does not prevent the switch

### Requirement: Interpret the action in context

Auto SHALL keep simple definitions and location requests light, even with incident terminology. An explicit request to act on the previous task MUST retain deep demand and carry relevant dimensions forward when available. A new task MUST be evaluated independently.

#### Scenario: Act on diagnosis

- **WHEN** “fix it” follows a deep diagnosis
- **THEN** Auto plans deep implementation with debugging context

#### Scenario: Locate a template

- **WHEN** the request asks where the production incident template is
- **THEN** the term alone does not trigger a deep investigation

### Requirement: Recognize common multilingual task intent

The local planner SHALL use prompt language independently of interface locale and retain policy fallback for unknown phrasing.

#### Scenario: Different interface and request languages

- **WHEN** a German definition question, Japanese implementation task and Spanish data loss investigation arrive on the same server
- **THEN** the planner distinguishes light, standard and deep demand respectively
