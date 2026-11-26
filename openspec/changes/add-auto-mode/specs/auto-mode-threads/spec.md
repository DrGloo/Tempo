## ADDED Requirements

### Requirement: Auto is selectable wherever a model is selected

The model picker SHALL offer Auto as a choice in the web composer, the mobile thread settings sheet, project defaults, server defaults and scheduled task settings. `tempo_thread_launch` and scheduled tasks SHALL accept Auto in place of a model selection.

#### Scenario: Choosing Auto in the web composer

- **WHEN** a user opens the model picker in the composer and chooses Auto
- **THEN** the composer shows Auto together with the model the router would currently pick

#### Scenario: Choosing Auto on mobile

- **WHEN** a user chooses Auto in the mobile thread settings sheet
- **THEN** the thread is in Auto and the composer control shows it

#### Scenario: Launching an Auto thread from an agent

- **WHEN** an agent calls `tempo_thread_launch` with Auto routing and no model
- **THEN** the new thread starts in Auto on a model chosen by the router

#### Scenario: Reaching Auto from the command palette and keyboard

- **WHEN** a user opens the model picker through the command palette or its keybinding
- **THEN** Auto is offered there as well

### Requirement: An Auto thread always holds a concrete model

A thread in Auto SHALL store a routing flag alongside a concrete provider instance and model. No provider adapter SHALL ever receive Auto as a model identifier.

#### Scenario: First message on an Auto thread

- **WHEN** a user sends the first message on a thread in Auto
- **THEN** the server resolves a concrete model through the router before starting the provider session and records the routing decision on the run

#### Scenario: Router is blocked at dispatch

- **WHEN** a message is sent on an Auto thread and the router returns blocked
- **THEN** the message is not sent to any provider and the user sees which providers were unusable and why

### Requirement: The server is authoritative for resolution

Clients MAY preview the router's choice, and the server SHALL resolve the model itself at dispatch from its own provider snapshots.

#### Scenario: Client preview is out of date

- **WHEN** a client previews one model and the server's snapshots at dispatch favor another
- **THEN** the thread runs on the server's choice and the composer updates to show it

### Requirement: Leaving Auto is always possible and keeps the current model

A user SHALL be able to switch a thread from Auto to a manually chosen model at any time, and back. Leaving Auto SHALL keep the thread on the model it was last resolved to until the user picks another.

#### Scenario: Switching to manual mid-thread

- **WHEN** a user picks a specific model on a thread that is in Auto
- **THEN** the routing flag is cleared and later turns use the picked model

#### Scenario: Switching back to Auto

- **WHEN** a user chooses Auto on a manual thread that already has a provider session
- **THEN** the thread is in Auto, stays on its current model for its own turns, and its delegated agents are routed automatically

### Requirement: Auto stays on one lead model per thread

Once resolved, an Auto thread SHALL keep its lead model across turns and MUST NOT switch provider or model between turns without a user action.

#### Scenario: Second turn

- **WHEN** a user sends a second message on an Auto thread
- **THEN** it runs on the same model as the first turn

#### Scenario: Lead model runs out of usage mid-thread

- **WHEN** the lead model hits a usage limit during a turn
- **THEN** the existing limit-recovery behavior applies and no silent switch occurs

### Requirement: Manual threads are unaffected

A thread that is not in Auto SHALL behave exactly as before this change, including the configured fallback model for new threads.

#### Scenario: Manual thread with fallback configured

- **WHEN** a new manual thread is created while the default model's provider is out of usage and a fallback model is configured
- **THEN** the fallback model is used as it is today

### Requirement: Auto uses only providers the user already connected

Auto MUST NOT enable a disabled provider, start an authentication flow, or request credentials.

#### Scenario: Only one provider connected

- **WHEN** a user with a single connected provider uses Auto
- **THEN** Auto selects among that provider's models and works without further setup

### Requirement: Auto has optional settings with working defaults

Settings SHALL expose an execution policy (default Balanced), a maximum number of concurrent delegated agents (default 4), and a list of provider instances to exclude from Auto. The policy SHALL be overridable per project. Auto SHALL work with none of these changed.

#### Scenario: Excluding a provider

- **WHEN** a user excludes a provider instance from Auto in settings
- **THEN** Auto no longer selects it, and it remains available for manual selection

#### Scenario: Project policy override

- **WHEN** a project sets its policy to Quality while the server default is Balanced
- **THEN** Auto threads in that project route under Quality

### Requirement: Auto works over every connection mode and in every language

Auto selection, resolution and display SHALL work for local, direct LAN or Tailscale, and SSH connections, and all new user-facing copy SHALL be translated on web and mobile.

#### Scenario: Remote browser

- **WHEN** a user connected from another device over Tailscale chooses Auto and sends a message
- **THEN** the model is resolved from the host server's providers and the remote client shows the resolved model
