# auto-mode-threads Specification

## Purpose

Define how users select, retain and leave Auto and how Tempo resolves and displays the model for each turn.

## Requirements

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

### Requirement: Auto resolves the lead at dispatch boundaries

The server SHALL resolve a concrete preview for an Auto launch and route each new independent Auto lead request at dispatch, before provider checks and runtime-mode clamping. A new selection uses the model's defaults with supported effort options. A fork or side chat with inherited history SHALL keep its source session. Subagents, steering, restart continuations, usage-limit resumes, completion wakes, and native commands MUST NOT start independent lead routing. An explicitly queued turn records its selection at admission and checks eligibility again before starting.

#### Scenario: Preview instance is disabled

- **WHEN** an Auto launch carries a preview selection on a disabled instance and the router selects another instance
- **THEN** the launch succeeds on the routed instance

#### Scenario: Routed provider offers fewer runtime modes

- **WHEN** the routed provider supports fewer runtime modes than the preview's provider
- **THEN** the thread's runtime mode is clamped against the routed provider's modes

#### Scenario: Restart continues the first run

- **WHEN** the server restarts during an Auto thread's first run and continues it
- **THEN** the continuation uses the model that run was routed to and the router is not called again

### Requirement: A blocked Auto resolution is shown, contacts no provider, and routes again next time

When routing the lead returns blocked, the server SHALL first refresh once each instance the router filtered as unauthenticated, in error, not installed, unavailable or awaiting its first check, and route again. If it is still blocked, the server SHALL record the run as failed with `routingBlocked` set to the blocked result and an error turn item with code `auto_routing_blocked`, SHALL start no provider session, and MUST NOT arm the run for usage-limit auto-resume. The thread SHALL stay in Auto with no provider thread, so the next dispatch routes again.

#### Scenario: Router is blocked at dispatch

- **WHEN** the first send on an Auto thread is blocked
- **THEN** no provider is contacted, the user's message stays in the thread, and the thread shows each filtered provider with its translated reason plus actions to choose a model (which leaves Auto) and to open provider settings

#### Scenario: Provider becomes usable later

- **WHEN** a provider that caused the block becomes usable
- **THEN** nothing is sent automatically, and the user's next send routes again

#### Scenario: Agent launch is blocked

- **WHEN** `tempo_thread_launch` or `create_threads` requests an Auto thread with a first message and routing is blocked
- **THEN** the result reports the blocked state and lists the blockers by reason code

#### Scenario: Blocked launch asked for a worktree

- **WHEN** a launch that asks for a new worktree (`tempo_thread_launch`, `create_threads` or a new-thread draft) is blocked
- **THEN** the thread's worktree is still prepared, and the send that later routes starts in it rather than in the shared checkout

#### Scenario: Provider not yet probed

- **WHEN** a first Auto dispatch runs before an otherwise usable provider's first probe completes
- **THEN** the server refreshes that provider and routes to it instead of reporting blocked

### Requirement: The server is authoritative for resolution

Clients MAY preview the router's choice, and the server SHALL resolve the model itself at dispatch from its own provider snapshots.

#### Scenario: Client preview is out of date

- **WHEN** a client previews one model and the server's snapshots at dispatch favor another
- **THEN** the thread runs on the server's choice and the composer updates to show it

#### Scenario: Resolved Auto thread

- **WHEN** an Auto thread has run once and provider usage changes
- **THEN** the composer shows Auto with the thread's own model and runs no preview

#### Scenario: Providers still loading

- **WHEN** a user opens a new Auto draft before the environment's provider snapshot has loaded
- **THEN** the trigger reads Auto with no model and no blocked state

### Requirement: Leaving Auto is always possible and keeps the current model

A user SHALL be able to switch a thread from Auto to a manually chosen model at any time, and back. Leaving Auto SHALL keep the thread on the model it was last resolved to until the user picks another. `thread.model-selection.set` that changes the instance or model, and `provider.switch`, SHALL clear `modelRouting` in the same event, whichever client or tool sent them. A `message.dispatch` on an Auto thread that has already run (a routed run or a provider thread) whose `modelSelection` changes the instance or model SHALL clear `modelRouting` in the same command and run on that selection, even without `modelRouting: null`; only before the thread has run is a dispatch's selection treated as a preview. A selection change that keeps the instance and model and changes only options SHALL keep Auto. Server-internal Auto resolution and reroute writes SHALL NOT clear it.

#### Scenario: Switching to manual mid-thread

- **WHEN** a user picks a specific model on a thread that is in Auto
- **THEN** the routing flag is cleared in the same command that sets the model, and later turns use the picked model

#### Scenario: Changing effort on an Auto thread

- **WHEN** a user changes reasoning effort on a resolved Auto thread
- **THEN** the thread stays in Auto and the next turn uses that effort

#### Scenario: Agent or older client sets a model

- **WHEN** `tempo_thread_configure`, or a client that predates Auto, sets a model on an Auto thread
- **THEN** the thread leaves Auto and keeps that model, and the `tempo_thread_configure` read result shows no `modelRouting`

#### Scenario: Picked model sent with the next message

- **WHEN** a client defers a cross-provider pick on a resolved Auto thread to its next `message.dispatch`, or a steer carries a different model
- **THEN** that message runs on the picked model and the thread leaves Auto

#### Scenario: Switching back to Auto

- **WHEN** a user chooses Auto on a manual thread that already has a provider session
- **THEN** the thread is in Auto, stays on its current model for its own turns, and its delegated agents are routed automatically

### Requirement: Effort controls follow the resolved model

Before an Auto thread is resolved, the web picker, the mobile thread settings sheet and the scheduled-task traits picker SHALL show no effort or trait controls, and `composer.effort` SHALL do nothing.

#### Scenario: Picker on an unsent Auto draft

- **WHEN** a user opens the picker on an unsent Auto draft
- **THEN** no effort column is shown

### Requirement: Auto belongs to lead threads

A thread whose `lineage.relationshipToParent` is `subagent`, app-owned or provider-native, SHALL be created without `modelRouting`; its routing decision is stored only on the parent's subagent record. A fork or side chat SHALL copy the source's `modelRouting` and `modelSelection` and SHALL NOT be lead-routed again.

#### Scenario: Delegated or native child

- **WHEN** an Auto lead delegates, with an explicit or an auto target, or its provider spawns a native subagent
- **THEN** the child thread has no `modelRouting`, runs on exactly the selection chosen for it, and receives neither the Auto instruction section nor the capabilities Auto block

#### Scenario: Follow-up sent to a routed child

- **WHEN** a user opens an auto-routed child and sends a follow-up
- **THEN** it runs on the child's concrete model as a manual thread

#### Scenario: Forking an Auto thread

- **WHEN** a user forks an Auto thread
- **THEN** the fork is in Auto on the source's current model

### Requirement: Auto prefers continuity between independent turns

An eligible lead SHOULD retain ownership when the next turn can use the same session. A new independent turn MAY switch models for a material change in demand, availability or user policy when context can transfer safely. Auto MUST NOT replace a turn that has already performed work.

#### Scenario: Second turn

- **WHEN** a short follow-up arrives with an eligible and adequate incumbent and no material change
- **THEN** the incumbent remains the lead and the run records the routing decision

#### Scenario: Lead model runs out of usage mid-thread

- **WHEN** the lead hits a usage limit after work has begun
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
- **THEN** Auto selects among that provider's models and works without further setup, even under the default policy when none of those models has a tier

### Requirement: Auto has optional settings with working defaults

Settings SHALL expose an execution policy (default Balanced), a maximum number of concurrent delegated agents (default 4), a list of provider instances to exclude from Auto, and tiers the user gives models that report none. The policy SHALL be overridable per project. Auto SHALL work with none of these changed. The effective policy SHALL be the thread's own `modelRouting.policy` when set (only `tempo_thread_launch`, `create_threads` and scheduled tasks set it), otherwise `resolveProjectAutoModePolicy(settings, projectId)`, read at each routing decision. `defaultModelRouting` SHALL store only the mode, never a policy.

#### Scenario: Excluding a provider

- **WHEN** a user excludes a provider instance from Auto in settings
- **THEN** Auto no longer selects it, and it remains available for manual selection

#### Scenario: Project policy override

- **WHEN** a project sets its policy to Quality while the server default is Balanced
- **THEN** Auto threads in that project route under Quality

#### Scenario: Policy changes after a thread starts

- **WHEN** a thread has no policy of its own and its project's policy changes to Quality
- **THEN** that thread's next delegated agent is routed under Quality

#### Scenario: Thread policy set by an agent

- **WHEN** a project sets Quality and an agent launches a thread with policy Speed
- **THEN** that thread routes under Speed

### Requirement: New-thread defaults resolve model and routing together

The most specific settings level that sets `defaultModelSelection` or `defaultModelRouting` SHALL decide both. A project `defaultModelRouting` of null means manual there. One resolver in `packages/shared` SHALL implement this for web and mobile. An explicit Auto or model choice in a composer draft SHALL win over defaults, and choosing Auto in a draft SHALL be sticky in the same way as choosing a model.

#### Scenario: Project sets only a model

- **WHEN** the server default is Auto and a project sets only `defaultModelSelection`
- **THEN** new threads in that project start manual on that model

#### Scenario: Auto draft shows no fallback banner

- **WHEN** a new draft starts in Auto
- **THEN** the fallback-model banner is not shown

### Requirement: Composer drafts keep their Auto choice

A composer draft SHALL persist its Auto choice on web and mobile, and moving a draft to another project or environment SHALL keep Auto. Auto SHALL NOT be part of a multi-model selection: choosing Auto clears other selections, and the Auto row cannot be toggled in additive mode.

#### Scenario: Reloading an Auto draft

- **WHEN** a user picks Auto in a new-thread draft and reloads
- **THEN** the draft is still in Auto

### Requirement: New threads inherit Auto from where they inherit their model

Wherever a new top-level thread inherits its caller's model, it SHALL also inherit the caller's `modelRouting`. Wherever it takes the project default model, it SHALL also take the effective default routing. This covers `tempo_thread_launch`, `create_threads` and `schedule_task` create. Default routing SHALL NOT apply to delegated children, to threads launched for a linked environment (`delegatedFrom` set), or to workflow agent steps, so a project default cannot turn parallel workflow steps into teams. On scheduled-task upsert, an omitted `modelRouting` SHALL keep the stored value and null SHALL clear it.

#### Scenario: Agent launches without a model

- **WHEN** an Auto thread's agent calls `tempo_thread_launch` with no model
- **THEN** the new thread is in Auto

#### Scenario: Workflow step in an Auto project

- **WHEN** a project's default routing is Auto and a workflow agent step starts in it
- **THEN** the step thread has no `modelRouting`

#### Scenario: Linked environment delegates here

- **WHEN** a linked environment delegates a task to this server and this server's default routing is Auto
- **THEN** the launched thread has no `modelRouting`

#### Scenario: Updating a scheduled task through MCP

- **WHEN** an agent updates an Auto scheduled task without passing `modelRouting`
- **THEN** the task stays in Auto

### Requirement: Retries reuse the committed resolution

When a `tempo_thread_launch` or `create_threads` request matches an already accepted receipt, the server SHALL use the committed thread's stored selection and routing and SHALL NOT call the router again.

#### Scenario: Retried launch

- **WHEN** an Auto launch is retried with the same request id and the router would now pick another model
- **THEN** the retry reports the committed thread and its model

### Requirement: Scheduled tasks in Auto

A scheduled task's `modelRouting` SHALL apply to `new_thread` runs and to the first run that creates a bound thread; later `continue` and `fresh_session` runs follow the bound thread's own routing, which the editor shows read-only. Each `new_thread` run routes afresh. A blocked run SHALL record `lastRunStatus` failed with the blocker's reason codes in a structured field that clients translate, and the next scheduled run SHALL route again.

#### Scenario: Scheduled Auto task while every provider is unusable

- **WHEN** an Auto `new_thread` task fires while every provider is unusable
- **THEN** that run is recorded as failed, the task row shows the translated blocker reason, and the next run routes again

### Requirement: Auto works over every connection mode and in every language

Auto selection, resolution and display SHALL work for local, direct LAN or Tailscale, and SSH connections, and all new user-facing copy SHALL be translated on web and mobile. The server SHALL advertise Auto support with an optional `autoMode` boolean in `ServerConfig`, and clients SHALL offer Auto only for an environment that advertises it.

#### Scenario: Remote browser

- **WHEN** a user connected from another device over Tailscale chooses Auto and sends a message
- **THEN** the model is resolved from the host server's providers and the remote client shows the resolved model

#### Scenario: Newer client on an older host

- **WHEN** a client connects to a server whose config lacks `autoMode`
- **THEN** the picker, settings and scheduled-task screens do not offer Auto, and a draft in Auto shows and sends its concrete preview model as a manual selection

#### Scenario: Labels stay distinct

- **WHEN** the picker shows the Auto row next to the permission mode named Auto, or Auto resolves to a provider-side router model such as Cursor's `auto`
- **THEN** the Auto row's copy has its own translation context and the trigger names the provider with the model, for example "Auto · Cursor Auto"
