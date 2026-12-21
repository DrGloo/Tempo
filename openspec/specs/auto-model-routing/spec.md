# auto-model-routing Specification

## Purpose

Choose an eligible model using task demand, provider availability, usage headroom and the user’s policy, and explain each decision.

## Requirements

### Requirement: Routing is a deterministic pure function

The router SHALL compute its result only from its inputs: provider snapshots, settings, project, current time, role, demand, policy, exclusions, the run's runtime and interaction modes, the stale-usage threshold and, on the server, the set of instance ids with a registered orchestration adapter. When no policy is passed, it SHALL fall back to `resolveProjectAutoModePolicy(settings, projectId)`. The same inputs SHALL always produce the same result, and the router MUST NOT perform I/O or call a model.

#### Scenario: Repeated call

- **WHEN** the router is called twice with identical inputs
- **THEN** both calls return the same selection and the same reasons

#### Scenario: Equal scores

- **WHEN** two candidates score equally
- **THEN** the provider's default model wins, then the earlier provider instance in stable order

### Requirement: Callers route against the thread's workspace models

Server callers SHALL pass the router the providers projected onto the thread's working directory with the same workspace-model projection explicit delegation uses, and SHALL use machine models when no workspace snapshot exists.

#### Scenario: Project-scoped OpenCode models

- **WHEN** a project's OpenCode config lists models absent from the machine catalog
- **THEN** Auto routes among the project's models

### Requirement: Unusable candidates are filtered before scoring

The router SHALL exclude a candidate when its provider instance is disabled, not installed, unauthenticated, in error status, unavailable, has no registered orchestration adapter for that instance, has a CLI version whose compatibility advisory status is `broken` (`incompatible_version`), is disabled for the project, or is in the user's Auto exclusion list; when the model is legacy; when it is a non-custom model in that instance's hidden-models preference (`hidden`); when a usage window that applies to the model is exhausted and has not reset; when the model's tier is below the minimum the role and demand require; or when the run is in plan interaction mode and the provider's snapshot has `showInteractionModeToggle` false (`interaction_mode_unsupported`); or when the caller requires its runtime mode exactly (an explicit `runtimeMode` on `delegate_task`) and the provider does not offer it (`runtime_mode_unsupported`). A provider that passes the provider filter but lists no models SHALL appear in the filtered list with reason `no_models`.

#### Scenario: Unauthenticated provider

- **WHEN** the highest-tier model belongs to a provider that is not authenticated
- **THEN** the router does not select it and the result's reasons record that it was filtered for authentication

#### Scenario: Exhausted window that has reset

- **WHEN** a model's usage window shows 100 percent used with a reset time in the past
- **THEN** the model is not filtered for usage

#### Scenario: Provider excluded by the user

- **WHEN** a provider instance is in the Auto exclusion list
- **THEN** none of its models are selected by the router

#### Scenario: Hidden model

- **WHEN** a user hides a model in the picker
- **THEN** Auto does not select it, and it can still be named in an explicit `delegate_task` target

#### Scenario: Broken CLI version

- **WHEN** an instance's installed CLI version is marked broken and another candidate qualifies
- **THEN** the router selects the other candidate and records `incompatible_version` for the broken one

#### Scenario: Plan mode with mixed providers

- **WHEN** a plan-mode run is routed and both a provider without a plan toggle and one with it qualify
- **THEN** the one with the toggle is selected

#### Scenario: Plan mode with no plan-capable provider

- **WHEN** a plan-mode run is routed and only providers without a plan toggle qualify
- **THEN** the router returns blocked

### Requirement: No candidate yields a blocker, not a downgrade

When no candidate passes the filter, the router SHALL return a blocked result with the reasons each candidate was filtered and MUST NOT select a model that failed the filter. A blocked result SHALL use `no_connected_providers` only when no instance is enabled, installed and authenticated, and SHALL use `all_providers_excluded` when every such instance was filtered as `project_disabled` or `excluded`.

#### Scenario: Deep task with only fast models available

- **WHEN** a task with `deep` demand is routed and every remaining candidate is `fast` tier
- **THEN** the router returns blocked with a reason that no model meets the required tier

#### Scenario: No providers connected

- **WHEN** the router is called with no usable provider instance
- **THEN** it returns blocked and does not throw

#### Scenario: Every connected provider is disabled for the project

- **WHEN** a project disables every connected provider
- **THEN** the blocked reason is `all_providers_excluded`

### Requirement: A lead's tier is a preference, not a minimum

When routing role `lead`, the router SHALL score with the policy's lead demand but SHALL NOT filter candidates by tier, and SHALL apply the frontier scarcity rule whatever the demand. Delegated `deep` tasks keep the frontier minimum.

#### Scenario: Only untiered providers under Balanced

- **WHEN** the policy is Balanced and every candidate for the lead has no tier
- **THEN** the lead is routed to one of them with reason `unknown_capability` and is not blocked

#### Scenario: Frontier model running low for the lead

- **WHEN** the lead is routed under Balanced, the only frontier model's headroom is below the scarcity threshold, and a standard model has room
- **THEN** the standard model is selected with reason `frontier_preserved`

### Requirement: Unknown tier is eligible only for standard work

A model with no tier SHALL be eligible for `standard` and `light` demand, SHALL rank below a known model of matching tier, and MUST NOT be selected for delegated `deep` demand.

#### Scenario: Only an unknown-tier provider is connected

- **WHEN** a `standard` demand task is routed and the only candidate has no tier
- **THEN** the router selects it and the reasons state its capability is unknown

#### Scenario: Unknown-tier model and deep demand

- **WHEN** a delegated `deep` demand task is routed and the only candidate has no tier
- **THEN** the router returns blocked

### Requirement: Usage headroom is scored from reported windows and never assumed

The router SHALL derive headroom from exactly the usage windows whose exhaustion would filter the candidate model, using one shared rule for both. A report marked `probeFailed` that still carries applicable windows SHALL be scored from those windows, with freshness from `checkedAt`. Headroom SHALL be unknown only when no applicable window reports a percentage or the report is marked unsupported; unknown headroom SHALL be scored between a provider known to have room and one known to be nearly exhausted, and MUST NOT be treated as unlimited.

#### Scenario: Known room beats unknown

- **WHEN** two otherwise equal candidates differ only in that one reports 20 percent used and the other reports no usage
- **THEN** the router selects the one reporting 20 percent used

#### Scenario: Unknown beats nearly exhausted

- **WHEN** two otherwise equal candidates differ only in that one reports 97 percent used and the other reports no usage
- **THEN** the router selects the one reporting no usage

#### Scenario: Stale usage data

- **WHEN** a candidate's usage was last checked more than twice the resolved provider health refresh interval ago, a threshold the caller passes in
- **THEN** the router still uses it and the reasons mark the usage as stale

#### Scenario: Failed probe with live windows

- **WHEN** a provider's last probe failed but a live turn reported 95 percent used
- **THEN** it ranks below an otherwise equal provider reporting 70 percent used

#### Scenario: Cursor auto model with a spent auto window

- **WHEN** a Cursor auto model has its auto window at 100 percent and its API window at 10 percent
- **THEN** it is not filtered and its headroom is derived only from windows that can filter it, so it is not reported as 0

### Requirement: A nearly spent model yields to one with room

When a model's known headroom is below the scarcity threshold, the router MUST NOT select it if any other candidate that passes the filter is not also below the threshold, whatever the demand, the other candidate's provider or its tier fit. A candidate with unknown headroom counts as having room. When every candidate is below the threshold the router SHALL score them as usual. When a `frontier` model was set aside this way for `light` or `standard` demand or for a lead, the reasons SHALL include `frontier_preserved`.

#### Scenario: Light task while the frontier model is nearly spent

- **WHEN** a `light` task is routed, the frontier model is at 92 percent used, and a standard model with room is available
- **THEN** the router selects the standard model with a reason that frontier usage is being preserved

#### Scenario: Deep task while the frontier model is nearly spent

- **WHEN** a `deep` task is routed and the frontier model at 92 percent used is the only frontier candidate
- **THEN** the router selects the frontier model

#### Scenario: The parent's provider is nearly spent

- **WHEN** a `standard` task is routed, every model on the parent's provider is at 92 percent used, and another provider has an untiered model
- **THEN** the router selects the other provider's model

#### Scenario: Deep task with a second frontier model

- **WHEN** a `deep` task is routed, the parent's frontier model is at 92 percent used, and another provider's frontier model has room
- **THEN** the router selects the other provider's model

### Requirement: Routing prefers providers that keep the run's runtime mode

A candidate whose `supportedRuntimeModes` is non-empty and excludes the run's runtime mode SHALL NOT be selected when any candidate that supports it passes the filter. When such a candidate is selected anyway, the result SHALL carry reason `runtime_mode_reduced`.

#### Scenario: Lead in a mode one provider lacks

- **WHEN** an Auto lead in runtime mode `auto` is routed and both an Antigravity and a Claude frontier model qualify
- **THEN** Claude is selected

#### Scenario: No candidate keeps the mode

- **WHEN** no qualifying candidate supports the run's runtime mode
- **THEN** a candidate is still selected, the permissions control shows the effective mode, and the reasons include `runtime_mode_reduced`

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
