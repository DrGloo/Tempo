# auto-delegation Specification

## Purpose

Let an Auto lead assign work and request independent review while the server enforces permissions, concurrency limits and recovery rules.

## Requirements

### Requirement: Delegation accepts an auto target

`delegate_task` SHALL accept a target that names a demand level (`light`, `standard` or `deep`) instead of a provider and model. For such a target the server SHALL choose the provider instance and model through the router using the task's role, the stated demand and the parent thread's policy. An auto target SHALL be mutually exclusive with an explicit provider, driver, model, `options` or `environmentId`, because option ids are provider-specific and Auto routes only within this environment. A `delegate_task` with no target on an Auto thread SHALL inherit the lead's model as today, record no routing decision, and count toward the concurrency cap. When a call matches an already accepted receipt, the server SHALL return the committed task with its stored selection and routing and SHALL NOT call the router or apply the cap again.

#### Scenario: Auto target on an Auto thread

- **WHEN** the lead of an Auto thread delegates with role `implementation` and an auto target of `standard` demand
- **THEN** the child starts on the model the router selected and the result reports that provider instance and model

#### Scenario: Auto target mixed with an explicit model

- **WHEN** a call supplies both an auto target and a model
- **THEN** the call is rejected with a message naming the conflict

#### Scenario: Auto target with a linked environment or options

- **WHEN** a call supplies an auto target together with `environmentId` or `options`
- **THEN** it fails with `invalid_request` naming the conflicting field, and no local or remote task is created

#### Scenario: Retry after acceptance

- **WHEN** `delegate_task` is retried with the same `clientRequestId` after acceptance, the cap is now full and the router would now pick another model
- **THEN** the retry returns the existing task with its committed model

#### Scenario: Explicit target on an Auto thread

- **WHEN** the lead of an Auto thread delegates with an explicit provider and model because the user named one
- **THEN** the child runs on exactly that model, as today

### Requirement: Auto targets are refused on manual threads

When the parent thread is not in Auto, a `delegate_task` call with an auto target SHALL fail with a message telling the agent to name a target, and existing delegation behavior SHALL be unchanged.

#### Scenario: Manual thread tries an auto target

- **WHEN** an agent on a manual thread calls `delegate_task` with an auto target
- **THEN** the call fails and no child thread is created

### Requirement: Independent review prefers a different model

For a task with role `review`, the router SHALL exclude the model that produced the work under review when another candidate passes the filter, and SHALL fall back to the same model with a stated reason when none does. The author's model SHALL be matched by driver and model slug, not by instance.

#### Scenario: Two providers connected

- **WHEN** the lead on provider A delegates a `review` task with an auto target and provider B has a qualifying model
- **THEN** the review runs on provider B's model

#### Scenario: One model available

- **WHEN** a `review` task is routed and the author's model is the only qualifying candidate
- **THEN** the review runs on that model and the routing reasons state that no independent model was available

#### Scenario: Same model on a second account

- **WHEN** the author ran on one Claude instance and the only other qualifying candidate is the same model on another Claude instance
- **THEN** the reasons state `no_independent_model`

### Requirement: Concurrent delegated agents are capped per Auto lead thread

On an Auto thread the server SHALL allow at most the configured maximum of app-owned delegated tasks, local or remote, whose parent is that thread and whose status is pending, running or waiting. Provider-native subagents and tasks delegated by children SHALL NOT count, and forks and side chats count separately. The server SHALL check the count when it handles `delegated_task.request` or `delegated_task.remote.request` under the parent thread's command lock, and `orchestrator_capabilities` SHALL report the running count by the same definition. A call past the limit SHALL fail without creating a child and SHALL tell the caller to continue when a running task completes. Follow-up turns on an existing child are never rejected by the cap.

#### Scenario: Reaching the cap

- **WHEN** four delegated tasks are running under an Auto thread with a cap of four and the lead delegates a fifth
- **THEN** the call fails with a concurrency-limit error and guidance to wait for a completion

#### Scenario: Slot frees up

- **WHEN** one of the running tasks reaches a terminal state and the lead delegates again
- **THEN** the new task starts

#### Scenario: Parallel calls

- **WHEN** N `delegate_task` calls arrive in parallel with k slots free
- **THEN** exactly k tasks are created and N-k fail with `concurrency_limit`

#### Scenario: Fork of a busy Auto thread

- **WHEN** an Auto thread has four running tasks and the user forks it
- **THEN** the fork's lead can delegate

### Requirement: Children cannot auto-delegate

A delegated child thread MUST NOT be able to use an auto target, and a thread whose `lineage.relationshipToParent` is `subagent` or which has `delegatedFrom` set MUST NOT start a thread in Auto: `create_threads` and `tempo_thread_launch` SHALL reject `modelRouting` auto from such a caller with `invalid_request`. `create_threads` and `tempo_thread_launch` SHALL reject `target.auto` from any caller with `invalid_request` telling it to use `modelRouting`.

#### Scenario: Child attempts auto delegation

- **WHEN** a child started by an Auto lead calls `delegate_task` with an auto target
- **THEN** the call fails and no grandchild is created

#### Scenario: Child starts Auto threads

- **WHEN** a delegated child calls `create_threads` with `modelRouting` auto
- **THEN** the call fails and no thread is created; without `modelRouting` the call behaves as today

#### Scenario: Auto target on thread creation

- **WHEN** `create_threads` passes `target.auto`
- **THEN** the call fails with a message naming `modelRouting`

### Requirement: A child that fails before doing work is rerouted once

Only the first child run of a task created by `delegate_task` with an auto target is eligible. It qualifies when its error item has class `usage_limit`, `provider_error` or `transport_error`, its code is not the workspace-preparation failure code, and the run has no turn item other than `user_message`, `reasoning`, `system_notice`, `checkpoint`, `handoff` and that error item. The server SHALL then route again with the current settings (Auto exclusions, project provider enablement), excluding the failed instance and every instance sharing its credential binding, with the same minimum tier, and restart the task on the new model. This SHALL happen at most once per task. A child that fails after producing work MUST NOT be restarted automatically.

The decision SHALL be made inside delegated-task finalization under the parent's lock, from persisted state only, and SHALL NOT happen when a cancel or stop is recorded on the task, the child or the parent run. It SHALL be applied by one idempotent command keyed on the failed run id that keeps the task id, child thread and workspace; sets the child's selection, the task row's provider, driver, model, selection and routing (with `reroutedFrom`) and the parent's subagent turn item; and starts a new run of the original task prompt with fresh context. It SHALL NOT write a terminal task status or open a completion delivery, and the failed run SHALL NOT be armed for usage-limit auto-resume. The child's runtime and interaction modes SHALL be recomputed for the new provider, never above the modes it was first started with.

#### Scenario: Rate limit on start

- **WHEN** a child's provider returns a usage-limit failure before any output and another qualifying model exists
- **THEN** the task restarts on the other model, keeps its task id, records the final routing decision with the provider and model it was moved from, and the lead receives no completion wake for the failed run

#### Scenario: No alternative

- **WHEN** a child fails on start and no other candidate passes the filter
- **THEN** the task fails with the blocker reasons and the lead is woken as for any failed task

#### Scenario: Second failure

- **WHEN** a rerouted child fails again
- **THEN** the task fails and is not rerouted a second time

#### Scenario: Failure after edits

- **WHEN** a child fails with a usage limit after it has produced a command, tool call, file change or assistant message
- **THEN** the task is reported as failed with its partial result and is not restarted

#### Scenario: Worktree preparation fails

- **WHEN** worktree preparation fails for an auto-routed child
- **THEN** it is not rerouted and keeps today's held-queue and retry behavior

#### Scenario: Restart before the rerouted run exists

- **WHEN** a qualifying failure is persisted and the server restarts before the rerouted run exists
- **THEN** recovery reroutes the task and does not report it failed

#### Scenario: Cancel lands before the reroute

- **WHEN** `task_cancel` or a lead Stop lands after the failure and before the reroute
- **THEN** no new run starts and the task ends cancelled

#### Scenario: Sibling instance on the same credential

- **WHEN** two Codex instances share one credential binding and one fails with a usage limit
- **THEN** the reroute does not select the other

#### Scenario: Follow-up on a routed child

- **WHEN** a follow-up to a completed auto-routed child fails on a usage limit before doing work
- **THEN** the follow-up task carries no routing, the child keeps its model, and existing limit recovery applies

### Requirement: Routing never widens permissions

A child started from an auto target SHALL be subject to the same runtime-mode and interaction-mode ceiling as any delegated child, and its approval requests SHALL be surfaced to the user as they are today. The lead MUST NOT gain the ability to approve them.

#### Scenario: Routed model does not offer the parent's mode

- **WHEN** the router selects a provider that does not support the parent's runtime mode
- **THEN** the child runs in the broadest mode that provider offers that does not exceed the parent's

#### Scenario: Explicit runtime mode on an auto target

- **WHEN** `delegate_task` has an auto target and an explicit `runtimeMode`
- **THEN** candidates that do not offer that mode are filtered out, and if none remain the call returns the blocked result rather than the mode error

### Requirement: Auto leads receive team-formation instructions

A thread in Auto SHALL receive an additional instruction section telling the lead to do small tasks itself, delegate with auto targets by default, name a listed model as an explicit target only when the user or the project's instructions name one for that kind of work or only that model can do the task, form the smallest team that fits the task, isolate agents that would edit the same checkout, obtain an independent review for non-trivial changes, and consolidate results. Threads not in Auto MUST NOT receive this section and SHALL keep the existing instruction never to switch provider or model unasked.

#### Scenario: Trivial request on an Auto thread

- **WHEN** a user asks an Auto thread for a one-line fix
- **THEN** the lead makes the change itself and starts no delegated agents

#### Scenario: Multi-part feature on an Auto thread

- **WHEN** a user asks an Auto thread for a feature with separable backend and frontend work
- **THEN** the lead delegates the parts with auto targets, uses worktree isolation for agents editing in parallel, and requests a review before reporting

#### Scenario: Project names a model for the work

- **WHEN** the project's instructions name a listed model for UI work and the lead of an Auto thread delegates UI work
- **THEN** it delegates with that provider and model as an explicit target and says why

#### Scenario: Manual thread with an unavailable model

- **WHEN** an agent on a manual thread finds its requested delegate model unavailable
- **THEN** it reports that and does not switch to another model

### Requirement: Capabilities describe the Auto context

On an Auto thread, `orchestrator_capabilities` SHALL report the policy, the concurrency cap, the number of delegated tasks currently running, and which tiers have at least one usable model.

#### Scenario: Lead checks capabilities

- **WHEN** the lead of an Auto thread calls `orchestrator_capabilities`
- **THEN** the result includes the Auto block along with the existing provider list

### Requirement: Routing decisions are recorded and visible

Each routing decision for a lead run or delegated task SHALL be persisted with the thread's events, including policy, role, demand, reason codes, candidate counts and any reroute. Every persisted routing field SHALL be a code, count, policy, role, demand or instance and model reference, never provider error text. Clients SHALL show, for each delegated agent, its role, provider, model and a translated one-line reason, in the web Agents panel and the mobile agents sheet. Routing records MUST stay in the local data directory.

#### Scenario: Inspecting an agent

- **WHEN** a user opens the Agents panel on an Auto thread with running children
- **THEN** each row shows the agent's role, model and why that model was chosen

#### Scenario: Rerouted agent

- **WHEN** an agent was rerouted after a provider failure
- **THEN** its row, `task_status` and the stored record show the model it ran on, the provider and model it was moved from and a reason code, and no provider message text

#### Scenario: Follow-up task row

- **WHEN** the Agents panel shows a follow-up task on a routed child
- **THEN** it shows no routing reason

#### Scenario: After a server restart

- **WHEN** the server restarts while an Auto thread has delegated tasks
- **THEN** the routing decisions for those tasks are still shown and the tasks recover as delegated tasks do today

### Requirement: Stopping an Auto thread stops its team

Stopping an Auto thread SHALL stop all of its delegated agents through the existing cancellation path, and a user SHALL be able to stop a single agent.

#### Scenario: User presses Stop on the lead

- **WHEN** a user stops an Auto thread with three running agents
- **THEN** all three agents are stopped and no reroute is started for them
