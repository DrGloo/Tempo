# model-profiles Specification

## Purpose

Record model tiers from provider metadata and user settings so routing can distinguish known and unknown capabilities.

## Requirements

### Requirement: Model entries carry an optional tier

Each model entry in a provider snapshot SHALL carry an optional `tier` of `frontier`, `standard` or `fast`. The tier SHALL come from the provider's own metadata when the provider reports one, otherwise from the bundled model manifest when the manifest lists the model, and SHALL otherwise be absent.

#### Scenario: Manifest-listed model

- **WHEN** a provider reports a model that the bundled manifest lists with a tier
- **THEN** the model entry in the snapshot carries that tier

#### Scenario: Model the manifest does not list

- **WHEN** a provider reports a model at runtime that neither the provider nor the manifest gives a tier for
- **THEN** the model entry has no tier

#### Scenario: Custom model

- **WHEN** a user adds a custom model slug to a provider instance
- **THEN** the model entry has no tier

### Requirement: Users can rate a model that reports no tier

The user SHALL be able to give a tier to a model on a provider instance in Auto's settings. Routing and `orchestrator_capabilities` SHALL apply that rating only to a model whose entry has no tier, and SHALL ignore it when the provider or the manifest gives one.

#### Scenario: Rated untiered model

- **WHEN** the user rates an untiered model `frontier` and a `deep` task is routed
- **THEN** the model is eligible and is routed as a `frontier` model

#### Scenario: Rating on a model that reports a tier

- **WHEN** the user's rating names a model whose provider reports `fast`
- **THEN** routing uses `fast`

### Requirement: Tier is never inferred from a model's name

The system MUST NOT derive a tier from a model's slug, display name or alias.

#### Scenario: Suggestive name without metadata

- **WHEN** a model named `example-mini` is reported with no tier metadata
- **THEN** its tier is absent and consumers treat it as unknown

### Requirement: Every provider driver has a declared tier source

Each built-in provider driver SHALL either populate tiers from a named source or leave them absent on purpose, and the choice SHALL be covered by that driver's status tests.

#### Scenario: Driver exposing only an agent-default model

- **WHEN** a driver's only model is its `default` sentinel
- **THEN** the entry has no tier and the provider remains usable for manual selection as before

### Requirement: Tier does not change manual selection

Adding tier metadata SHALL NOT change which models the picker lists, their order, or which model is the default for manual selection.

#### Scenario: Picker with tier metadata present

- **WHEN** a user opens the model picker on a manual thread
- **THEN** the listed models, their order and the default are the same as before tier metadata existed
