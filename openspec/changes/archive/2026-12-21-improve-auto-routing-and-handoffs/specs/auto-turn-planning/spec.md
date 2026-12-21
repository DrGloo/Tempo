## ADDED Requirements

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
