## ADDED Requirements

### Requirement: Routing is a deterministic pure function

The router SHALL compute its result only from its inputs: provider snapshots, settings, project, current time, role, demand, policy and exclusions. The same inputs SHALL always produce the same result, and the router MUST NOT perform I/O or call a model.

#### Scenario: Repeated call

- **WHEN** the router is called twice with identical inputs
- **THEN** both calls return the same selection and the same reasons

#### Scenario: Equal scores

- **WHEN** two candidates score equally
- **THEN** the provider's default model wins, then the earlier provider instance in stable order

### Requirement: Unusable candidates are filtered before scoring

The router SHALL exclude a candidate when its provider instance is disabled, not installed, unauthenticated, in error status, unavailable, has no orchestration adapter, is disabled for the project, or is in the user's Auto exclusion list; when the model is legacy; when a usage window that applies to the model is exhausted and has not reset; or when the model's tier is below the minimum the role and demand require.

#### Scenario: Unauthenticated provider

- **WHEN** the highest-tier model belongs to a provider that is not authenticated
- **THEN** the router does not select it and the result's reasons record that it was filtered for authentication

#### Scenario: Exhausted window that has reset

- **WHEN** a model's usage window shows 100 percent used with a reset time in the past
- **THEN** the model is not filtered for usage

#### Scenario: Provider excluded by the user

- **WHEN** a provider instance is in the Auto exclusion list
- **THEN** none of its models are selected by the router

### Requirement: No candidate yields a blocker, not a downgrade

When no candidate passes the filter, the router SHALL return a blocked result with the reasons each candidate was filtered and MUST NOT select a model that failed the filter.

#### Scenario: Deep task with only fast models available

- **WHEN** a task with `deep` demand is routed and every remaining candidate is `fast` tier
- **THEN** the router returns blocked with a reason that no model meets the required tier

#### Scenario: No providers connected

- **WHEN** the router is called with no usable provider instance
- **THEN** it returns blocked and does not throw

### Requirement: Unknown tier is eligible only for standard work

A model with no tier SHALL be eligible for `standard` and `light` demand, SHALL rank below a known model of matching tier, and MUST NOT be selected for `deep` demand.

#### Scenario: Only an unknown-tier provider is connected

- **WHEN** a `standard` demand task is routed and the only candidate has no tier
- **THEN** the router selects it and the reasons state its capability is unknown

#### Scenario: Unknown-tier model and deep demand

- **WHEN** a `deep` demand task is routed and the only candidate has no tier
- **THEN** the router returns blocked

### Requirement: Usage headroom is scored from reported windows and never assumed

The router SHALL derive headroom from the usage windows that apply to the candidate model. A provider that reports no usage, or whose usage probe failed, SHALL be treated as unknown headroom, scored between a provider known to have room and one known to be nearly exhausted, and MUST NOT be treated as unlimited.

#### Scenario: Known room beats unknown

- **WHEN** two otherwise equal candidates differ only in that one reports 20 percent used and the other reports no usage
- **THEN** the router selects the one reporting 20 percent used

#### Scenario: Unknown beats nearly exhausted

- **WHEN** two otherwise equal candidates differ only in that one reports 97 percent used and the other reports no usage
- **THEN** the router selects the one reporting no usage

#### Scenario: Stale usage data

- **WHEN** a candidate's usage was last checked more than two provider refresh intervals ago
- **THEN** the router still uses it and the reasons mark the usage as stale

### Requirement: Scarce frontier usage is preserved for work that needs it

When a `frontier` model's headroom is below the scarcity threshold, the router MUST NOT select it for `light` or `standard` demand if any other candidate passes the filter, and SHALL still allow it for `deep` demand.

#### Scenario: Light task while the frontier model is nearly spent

- **WHEN** a `light` task is routed, the frontier model is at 92 percent used, and a standard model with room is available
- **THEN** the router selects the standard model with a reason that frontier usage is being preserved

#### Scenario: Deep task while the frontier model is nearly spent

- **WHEN** a `deep` task is routed and the frontier model at 92 percent used is the only frontier candidate
- **THEN** the router selects the frontier model

### Requirement: Policies adjust weights, not the algorithm

The router SHALL support the policies Balanced, Quality, Speed and Cost efficient, with Balanced as the default. A policy SHALL change only scoring weights and the default tier for a lead, and MUST NOT relax the filter.

#### Scenario: Quality policy

- **WHEN** a `standard` task is routed under Quality with a frontier model and a standard model both having room
- **THEN** the router selects the frontier model

#### Scenario: Cost efficient policy

- **WHEN** the same task is routed under Cost efficient
- **THEN** the router selects the standard model

#### Scenario: Policy cannot bypass the filter

- **WHEN** any policy is used and a model's usage window is exhausted
- **THEN** that model is not selected

### Requirement: Every result explains itself from real inputs

Each router result SHALL include reason codes from a closed set, the number of candidates considered and filtered, and for each filtered candidate the filter that removed it. Reasons MUST be derived only from the inputs, and the router MUST NOT emit capability comparisons or usage figures it was not given.

#### Scenario: Selection reasons

- **WHEN** the router selects a model
- **THEN** the result lists the reason codes that decided it, such as tier match, usage headroom, same provider as parent, or frontier preserved

#### Scenario: Weights are documented

- **WHEN** a maintainer reads the router source
- **THEN** each weight and threshold has a stated rationale next to it
