## ADDED Requirements

### Requirement: Delegation accepts an auto target

`delegate_task` SHALL accept a target that names a demand level (`light`, `standard` or `deep`) instead of a provider and model. For such a target the server SHALL choose the provider instance and model through the router using the task's role, the stated demand and the parent thread's policy. An auto target SHALL be mutually exclusive with an explicit provider, driver or model.

#### Scenario: Auto target on an Auto thread

- **WHEN** the lead of an Auto thread delegates with role `implementation` and an auto target of `standard` demand
- **THEN** the child starts on the model the router selected and the result reports that provider instance and model

#### Scenario: Auto target mixed with an explicit model

- **WHEN** a call supplies both an auto target and a model
- **THEN** the call is rejected with a message naming the conflict

#### Scenario: Explicit target on an Auto thread

- **WHEN** the lead of an Auto thread delegates with an explicit provider and model because the user named one
- **THEN** the child runs on exactly that model, as today

### Requirement: Auto targets are refused on manual threads

When the parent thread is not in Auto, a `delegate_task` call with an auto target SHALL fail with a message telling the agent to name a target, and existing delegation behavior SHALL be unchanged.

#### Scenario: Manual thread tries an auto target

- **WHEN** an agent on a manual thread calls `delegate_task` with an auto target
- **THEN** the call fails and no child thread is created

### Requirement: Independent review prefers a different model

For a task with role `review`, the router SHALL exclude the model that produced the work under review when another candidate passes the filter, and SHALL fall back to the same model with a stated reason when none does.

#### Scenario: Two providers connected

- **WHEN** the lead on provider A delegates a `review` task with an auto target and provider B has a qualifying model
- **THEN** the review runs on provider B's model

#### Scenario: One model available

- **WHEN** a `review` task is routed and the author's model is the only qualifying candidate
- **THEN** the review runs on that model and the routing reasons state that no independent model was available

### Requirement: Concurrent delegated agents are capped per thread tree

On an Auto thread the server SHALL allow at most the configured maximum of non-terminal delegated tasks under one root thread. A call past the limit SHALL fail without creating a child and SHALL tell the caller to continue when a running task completes.

#### Scenario: Reaching the cap

- **WHEN** four delegated tasks are running under an Auto thread with a cap of four and the lead delegates a fifth
- **THEN** the call fails with a concurrency-limit error and guidance to wait for a completion

#### Scenario: Slot frees up

- **WHEN** one of the running tasks reaches a terminal state and the lead delegates again
- **THEN** the new task starts

### Requirement: Children cannot auto-delegate

A delegated child thread MUST NOT be able to use an auto target.

#### Scenario: Child attempts auto delegation

- **WHEN** a child started by an Auto lead calls `delegate_task` with an auto target
- **THEN** the call fails and no grandchild is created

### Requirement: A child that fails before doing work is rerouted once

When a child started from an auto target fails with a usage-limit or provider-unavailable failure before producing any turn item, the server SHALL route again excluding the failed provider instance, with the same minimum tier, and restart the task on the new model. This SHALL happen at most once per task. A child that fails after producing work MUST NOT be restarted automatically.

#### Scenario: Rate limit on start

- **WHEN** a child's provider returns a usage-limit failure before any output and another qualifying model exists
- **THEN** the task restarts on the other model, keeps its task id, and records both routing decisions

#### Scenario: No alternative

- **WHEN** a child fails on start and no other candidate passes the filter
- **THEN** the task fails with the blocker reasons and the lead is woken as for any failed task

#### Scenario: Second failure

- **WHEN** a rerouted child fails again
- **THEN** the task fails and is not rerouted a second time

#### Scenario: Failure after edits

- **WHEN** a child fails with a usage limit after it has produced turn items
- **THEN** the task is reported as failed with its partial result and is not restarted

### Requirement: Routing never widens permissions

A child started from an auto target SHALL be subject to the same runtime-mode and interaction-mode ceiling as any delegated child, and its approval requests SHALL be surfaced to the user as they are today. The lead MUST NOT gain the ability to approve them.

#### Scenario: Routed model does not offer the parent's mode

- **WHEN** the router selects a provider that does not support the parent's runtime mode
- **THEN** the child runs in the broadest mode that provider offers that does not exceed the parent's

### Requirement: Auto leads receive team-formation instructions

A thread in Auto SHALL receive an additional instruction section telling the lead to do small tasks itself, delegate with auto targets without choosing models, form the smallest team that fits the task, isolate agents that would edit the same checkout, obtain an independent review for non-trivial changes, and consolidate results. Threads not in Auto MUST NOT receive this section and SHALL keep the existing instruction never to switch provider or model unasked.

#### Scenario: Trivial request on an Auto thread

- **WHEN** a user asks an Auto thread for a one-line fix
- **THEN** the lead makes the change itself and starts no delegated agents

#### Scenario: Multi-part feature on an Auto thread

- **WHEN** a user asks an Auto thread for a feature with separable backend and frontend work
- **THEN** the lead delegates the parts with auto targets, uses worktree isolation for agents editing in parallel, and requests a review before reporting

#### Scenario: Manual thread with an unavailable model

- **WHEN** an agent on a manual thread finds its requested delegate model unavailable
- **THEN** it reports that and does not switch to another model

### Requirement: Capabilities describe the Auto context

On an Auto thread, `orchestrator_capabilities` SHALL report the policy, the concurrency cap, the number of delegated tasks currently running, and which tiers have at least one usable model.

#### Scenario: Lead checks capabilities

- **WHEN** the lead of an Auto thread calls `orchestrator_capabilities`
- **THEN** the result includes the Auto block along with the existing provider list

### Requirement: Routing decisions are recorded and visible

Each routing decision for a lead run or delegated task SHALL be persisted with the thread's events, including policy, role, demand, reason codes, candidate counts and any reroute. Clients SHALL show, for each delegated agent, its role, provider, model and a translated one-line reason, in the web Agents panel and the mobile agents sheet. Routing records MUST stay in the local data directory.

#### Scenario: Inspecting an agent

- **WHEN** a user opens the Agents panel on an Auto thread with running children
- **THEN** each row shows the agent's role, model and why that model was chosen

#### Scenario: Rerouted agent

- **WHEN** an agent was rerouted after a provider failure
- **THEN** its row shows the model it ran on and that it was moved from another provider

#### Scenario: After a server restart

- **WHEN** the server restarts while an Auto thread has delegated tasks
- **THEN** the routing decisions for those tasks are still shown and the tasks recover as delegated tasks do today

### Requirement: Stopping an Auto thread stops its team

Stopping an Auto thread SHALL stop all of its delegated agents through the existing cancellation path, and a user SHALL be able to stop a single agent.

#### Scenario: User presses Stop on the lead

- **WHEN** a user stops an Auto thread with three running agents
- **THEN** all three agents are stopped and no reroute is started for them
