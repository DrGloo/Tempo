## Context

The request behind this change describes a full multi-agent orchestration system: registry, usage manager, router, planner, DAG scheduler, handoff contracts, recovery, analytics. An investigation of the codebase shows most of that already exists in Tempo under other names.

| Requested piece               | What Tempo has today                                                                                                                                                                                                                      | Gap                                                                                 |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Provider and model discovery  | `ProviderRegistry` and `managedProvider` probe every instance on a 5-minute interval; `ServerProvider` carries install, auth, status, availability and `models`                                                                           | None                                                                                |
| Capability registry           | `ServerProviderModel` with option descriptors (reasoning effort and others)                                                                                                                                                               | No strength, speed or cost signal on a model                                        |
| Usage intelligence            | `ServerProviderUsageLimits`: percent used per window with reset times, probed and pushed live during turns, for Codex, Claude, Antigravity, Cursor, Grok, OpenCode and Muse. `exhaustedUsageWindow` knows which window blocks which model | Pi, Kiro, fx and ACP Registry report nothing. No absolute counts anywhere           |
| Usage-aware selection         | `resolveNewThreadModelSelection` (one configured fallback) and the text-generation fallback chain                                                                                                                                         | Two-model fallback only, fixed driver order                                         |
| Multi-agent execution         | `delegate_task`: cross-provider children, roles, worktree isolation, async completion wakes, recursive cancel, restart recovery, idempotent retries, mode ceiling                                                                         | The parent must name the model. No concurrency cap. No hard depth limit. No reroute |
| Agent visibility and controls | Agents panel (web), agents sheet (mobile), child approvals in the parent, stop per agent                                                                                                                                                  | No "why this model"                                                                 |
| Per-turn cost and tokens      | `ThreadTokenUsageSnapshot`, `UsageService` with LiteLLM prices                                                                                                                                                                            | Pull-only, historical, fetched from the network                                     |

Two constraints shape the design. A thread is one provider session, so "the orchestrator" is the thread's own agent and already holds `delegate_task`. And today's instructions tell agents "Provider or model unavailable: say so. Never switch unasked", which Auto mode must lift only for threads the user put in Auto.

## Goals / Non-Goals

**Goals:**

- A user picks Auto, sends a task, and Tempo chooses the lead model and each delegated agent's model from that user's connected providers and current usage.
- Every choice is made by one deterministic, pure, tested function and carries reasons built from real inputs.
- Unknown capability or usage is represented as unknown and is never treated as unlimited.
- Manual selection behaves exactly as before.
- Works on web, desktop and mobile, over local and remote connections, and from MCP tools and scheduled tasks.

**Non-Goals:**

- **A server-side DAG planner and scheduler.** The lead agent already sequences work through async delegation and completion wakes, and Tempo workflows already cover durable scripted graphs. A second engine would duplicate both. Revisit only if evals show leads cannot order dependent work.
- **Dollar estimates and budgets.** No provider exposes absolute remaining quota; prices come from a network table. Tier stands in for relative cost. Presenting numbers here would be fabrication.
- **A structured result contract for children.** Children on eleven different harnesses cannot be held to one JSON schema reliably. The lead reads the child's text result as it does today; the role prefix asks for files changed, tests run and open issues.
- **Merging child worktrees automatically.** No such path exists today; the lead integrates, as now.
- **Routing to linked machines.** Candidates are the thread's own environment. An auto target with `environmentId` is rejected rather than half-supported.
- **Pause, and reassigning a running agent.** Stop and re-delegate cover it.
- **A model call to classify the user's request.** See decision 5.
- **Mapping demand to reasoning effort.** Routed selections take the model's default options; inheritance stays as today. No signal says which effort a demand needs.
- **Telemetry or analytics leaving the machine.**

## Decisions

### 1. Auto is a routing flag beside the model selection, not a sentinel model

A thread gains `modelRouting: { mode: "auto", policy? } | undefined`. `modelSelection` stays a concrete `{ instanceId, model, options }` at all times.

_Why:_ every consumer of `modelSelection` (adapters, picker, token usage, limit recovery, sticky selections) keeps working without learning a sentinel. `03_providers.md` already warns that the `"Default"` sentinel must never reach a provider; a second sentinel repeats that trap. Leaving Auto is just clearing the flag, and the thread keeps the model it was on.

_Alternative rejected:_ `instanceId: "auto"`. Smaller diff, but every decode site needs a guard and a missed one sends "auto" to a CLI.

Rules that keep the flag unsurprising:

- **Where the lead is routed.** Only for a thread with no prior run and no subagent lineage (a fork or side chat only when its source never ran either, so it holds no model of its own), in `ThreadLaunchService` and in `thread.create` or the first `message.dispatch`, before `assertProviderInstanceEnabled` and runtime-mode clamping. The client's `modelSelection` for an unresolved Auto thread is a preview and is replaced; the routed selection carries the model's default options. Continuations, limit resumes, completion wakes, compaction and scheduled reuse never route. Retries that match an accepted receipt reuse the committed selection.
- **Blocked.** Before giving up, the server refreshes once any instance filtered for status, the same re-probe explicit targets get today. If the route is still blocked, the run is recorded as failed with `routingBlocked` (the router's blocked result) and an `error` turn item with code `auto_routing_blocked` and class `provider_error`, not retryable; no provider session starts. Keeping the run means the user's message and the reasons stay visible after a reconnect and on every client, and the existing failed-run handling applies. The run is never armed for usage-limit auto-resume. The thread stays in Auto with no provider thread, so the next send routes again; picking a model leaves Auto. A blocked launch still prepares the workspace it asked for, as a launch without a message does, so the send that routes later starts in its worktree; the blocked run carries no `workspacePreparation`, which would hold the queue behind a run that never had a provider thread. MCP launches report the blocked reasons in their result; scheduled tasks record them as structured reason codes beside `lastRunError` and route again next time.
- **Leaving.** `thread.model-selection.set` that changes instance or model, and `provider.switch`, clear `modelRouting` in the same event, whoever sent them. So does a `message.dispatch` naming another instance or model once the thread has run: clients defer cross-instance picks to the next send and never send `modelRouting: null`, so only an unrun thread's dispatch selection is a preview. That makes the picker one command, and old clients and `tempo_thread_configure` leave Auto correctly. An options-only change keeps Auto. Server-internal resolution and reroute writes do not clear it.
- **Lineage.** `makeSubagentChildThread` strips `modelRouting`, so delegated and provider-native children are manual threads and never get the Auto instructions or lead routing; their decision lives on the parent's subagent record. Forks and side chats keep the source's flag and model; one whose source never ran is routed on its first message. New top-level threads inherit routing wherever they inherit a model; default routing is not applied to children, linked-environment launches or workflow agent steps, so a project default cannot multiply teams.
- **Version skew.** `ServerConfig.autoMode` (optional boolean, like `secretProviderSettings`) tells clients the host understands `modelRouting`; an older server would silently drop it. Clients offer Auto only when it is set.

### 2. The router is one pure function in `packages/shared`

```
route({ providers, settings, projectId, now, role, demand, policy, exclude? })
  -> { selection, reasons[], considered, alternatives[] } | { blocked, reasons[] }
```

It lives beside `exhaustedUsageWindow` and reuses it. Server and both clients can call it, so the picker can preview "Auto · Sonnet 5.5" before sending without a round trip, and the server stays authoritative at dispatch.

Stages:

1. **Hard filter.** Drop a candidate when its instance is disabled, not installed, unauthenticated, in error, unavailable, has no V2 adapter, is turned off for the project, is in the user's Auto exclusion list, has an exhausted usage window for that model, is legacy, or is below the role's minimum tier. These match the checks `providerConstraints`, `openSession` and the picker make today: the adapter check is per instance (`supportedAdapterInstanceIds`, server-only; clients omit it), a CLI version whose advisory is `broken` is filtered as `incompatible_version`, a hidden non-custom model is filtered as `hidden`, and a plan-mode run filters providers with no plan toggle. Server callers pass providers projected onto the thread's working directory (`withWorkspaceModels`), as explicit delegation does.
2. **Score** the survivors on three terms: tier fit for the demand, usage headroom, and continuity (same instance as the parent, which avoids a cold provider start and keeps options inheritable).
3. **Tie-break** by the provider's `isDefault` model, then by stable instance order, so results are deterministic.

Runtime mode is a preference, not a fourth term: a candidate that would reduce the run's runtime mode is never selected while one that keeps it passes the filter, and selecting one anyway adds `runtime_mode_reduced`.

_Why three terms and not the ten in the request:_ reliability, latency, context size and tool access have no data source in Tempo today. A weight with no input behind it is the arbitrary scoring the request itself forbids. Terms get added when a real signal exists.

### 3. Model tier is the only new capability metadata

`ServerProviderModel.tier?: "frontier" | "standard" | "fast"`. Sources, in order: the provider's own metadata where it has any; the bundled manifest for Codex, Claude and Antigravity (which already carries per-model status and release dates); otherwise absent.

An absent tier means unknown. The router treats unknown as eligible only for `light` and `standard` delegated demand and ranks it below a known `standard` model, and says so in the reasons. A provider whose only model is the `"default"` sentinel (fx, Kiro, Pi, ACP Registry) is therefore usable as a worker, and as a lead (decision 5), but never auto-selected for a delegated `deep` task.

_Alternative rejected:_ inferring tier from model names (`haiku`, `mini`, `flash`). The request forbids it and it rots with every release.

**User ratings.** Unknown-tier providers turned out common in practice (Cursor and OpenCode leave every model untiered), so `autoMode.modelTiers` lets the user rate a model that reports no tier. The router and `orchestrator_capabilities` apply a rating only where the provider and manifest give none, so a rating can never contradict real metadata and goes stale harmlessly when a provider starts reporting tiers.

### 4. Usage headroom is derived from windows that already exist

Headroom for a candidate is `100 - max(usedPercent)` over the windows that `exhaustedUsageWindow`'s per-driver rules say apply to that model. Both call one extracted `applicableUsageWindows(provider, model)` so they cannot drift. It has three states: known (with `checkedAt` freshness), stale (older than twice the resolved `providerHealthRefreshInterval`, passed in by the caller; treated as known but flagged in reasons), and unknown (no applicable window reports a percentage, or the provider reports usage as unsupported). A `probeFailed` report that still carries windows, retained or pushed live, is scored from them.

Unknown headroom scores as a fixed middle value: below a provider known to have room, above one known to be nearly spent. It is never read as unlimited. No new probes are added; the router reads the snapshot the registry already keeps fresh and that live turns already update. The one exception is the existing single re-probe before refusing, which the server runs on a blocked result (decision 1).

A scarcity rule keeps work off models about to run out: a model whose headroom is under a threshold is not selected while any other candidate that passes the filter has room, because a child that hits its limit after doing work is not rerouted (decision 7). Without it, tier fit and continuity outweigh headroom, and a nearly spent model on the lead's provider beats an unused one elsewhere. For `light` and `standard` demand and for the lead this also keeps the last of a `frontier` model for deep work.

### 5. The lead classifies; the server does not call a model to do it

The lead model for a new Auto thread is chosen from policy alone: Balanced and Quality score toward `frontier`; Speed and Cost efficient toward `standard`. For the lead this is a preference, not a minimum: the lead is routed with no tier filter and the scarcity rule applies. Otherwise a user with only untiered providers (Cursor, Grok, OpenCode, Kiro, Pi, fx, Muse, ACP, and the `Replay (dev)` instance) would be blocked under the default policy, contradicting "works without further setup". Blocker-not-downgrade stays strict for delegated demand, where the lead can choose to do the work itself. The lead then states `role` and `demand` on each `delegate_task`. That is model-based classification with zero extra calls, made by the agent that has read the code.

_Trade-off:_ a trivial question in Balanced mode is answered by a frontier model. Accepted for now: the scarcity rule in decision 4 steps the lead down when the frontier model is running low, and users who care choose Cost efficient.

_Alternative considered:_ classify the first message with `TextGeneration` on a cheap model. It adds a second or more before the first token, a failure mode, and a model call per thread. Decided against for this change; see Resolved Questions for the trigger to revisit.

### 6. `delegate_task` gains an auto target

`target: { auto: { demand: "light" | "standard" | "deep" } }` alongside the existing explicit fields, mutually exclusive with `providerInstanceId`, `driverKind`, `model`, `options` (option ids are provider-specific) and `environmentId` (routing to linked machines is a non-goal, and today a remote target would silently drop `auto`). `create_threads` and `tempo_thread_launch` reject `target.auto`; they take `modelRouting` instead, and refuse Auto from a subagent caller so the depth rule cannot be bypassed. `role` already exists. `resolveTarget` calls the router with the parent's policy.

Role-specific rule: for `role: "review"` the router excludes the model that wrote the work (the parent's, or the sibling named in an optional `independentOf` task id) when another candidate passes the filter, so independent review means a different model where the user has one. The author is matched by driver and model slug, since the same model on a second account is not independent.

Auto targets are accepted only when the parent thread is in Auto. On a manual thread the call fails with a message telling the agent to name a target, so manual behavior and its evals are untouched.

`orchestrator_capabilities` on an Auto thread returns an `auto` block (policy, cap, running count, tiers available) and still lists providers, so the lead can see the team it could form without choosing models.

### 7. Guard rails are deterministic server checks

- **Concurrency.** At most `maxConcurrentAgents` (default 4) app-owned delegated tasks, local or remote, may be pending, running or waiting directly under the Auto lead thread. Not "per root thread": `rootThreadId` spans forks, and grandchildren lock on their own parent, so no single lock could cover the count. The check runs in the `delegated_task.request` and `delegated_task.remote.request` deciders under the parent thread's lock, so parallel tool calls cannot overshoot, and `orchestrator_capabilities` uses the same count. Receipt retries skip it; follow-ups on existing children are not gated. A call past the cap fails with `concurrency_limit` and a `next` telling the lead to continue after a completion wake. Rejecting is chosen over queueing because a queue needs new persisted state, recovery and UI, and the lead already handles "wait for a child".
- **Depth.** A subagent thread cannot use an auto target. Explicit targets from children keep today's behavior.
- **Reroute.** Only the first child run of a task created with an auto target qualifies: error class `usage_limit`, `provider_error` or `transport_error`, not the workspace-preparation failure code, and no turn item beyond `user_message`, `reasoning`, `system_notice`, `checkpoint`, `handoff` and the error itself. ("Before any turn item" is never literally true: the task prompt and the failure are items.) The decision is made inside delegated-task finalization under the parent's lock from persisted state, the way the restart-continuation deferral already works, so boot recovery reaches the same answer and a recorded cancel or stop prevents it. One idempotent command keyed on the failed run id keeps the task id, child thread and workspace; updates the child's selection, the task row's provider, driver, model, selection and routing (`reroutedFrom`) and the parent's subagent turn item; and starts a fresh-context run of the original prompt. It writes no terminal status, opens no completion delivery, and the failed run is not armed for limit auto-resume. Routing reruns with current settings, excludes the failed instance and every instance sharing its credential binding, and modes are recomputed for the new provider, never above the child's original ones. One reroute per task; follow-up tasks drop `routing` and are never rerouted. If nothing passes the filter the task fails with the blocker text and the lead decides. A child that failed after doing work is never restarted, to avoid duplicate edits.
- **Mid-thread lead exhaustion.** Unchanged: `OrchestrationV2LimitRecovery` already handles it, with today's banner. The user can pick another model, which leaves Auto. No silent mid-conversation switch in this change.

### 8. Routing decisions are events, shown where agents already appear

A `routing` struct (`policy`, `role`, `demand`, reason codes, counts of candidates considered and filtered, `reroutedFrom?`) is stored on the run for the lead and on `OrchestrationV2Subagent` for children. Reason codes are a closed enum translated on the client, so explanations are localized and cannot contain invented comparisons. Every persisted routing field is a code, count, policy, role, demand or instance and model reference, never provider error text; `RoutingDecisionReroute.reason` becomes a closed literal (`usage_limit`, `provider_unavailable`) rather than free text.

Display: composer footer shows "Auto · <model>"; the Agents panel row and tooltip (web) and `SubagentRow` (mobile) add a one-line reason. Wire cost is a few short fields per run and per subagent, on rows already sent.

This is the whole observability story. It lives in the local event store, is inspectable per thread, and nothing is sent anywhere.

### 9. Auto instructions are a separate section, sent only to Auto threads

A new section in `orchestrationInstructions.ts`, appended when the thread is in Auto, under Codex's 4,000-byte per-section limit. It covers: do small tasks yourself; delegate with `target.auto` by default, and name a model only when the user or the project's instructions name one for the work or only that model can do it, since the router sees tier and usage but not those; smallest useful team; use `isolation: "worktree"` when two agents would edit the same checkout; get a `review` agent for non-trivial changes; consolidate and report. The base section's "Never switch unasked" stays word for word for manual threads.

The session manager keeps the thread's MCP session `auto` capability in step with `modelRouting` at each turn start, without reissuing the credential live MCP clients hold. Providers that build instructions per turn (Codex, ACP, OpenCode v2) follow a toggle on their next turn. Claude, Pi and OpenCode v1 fix their instructions when the process or session opens, and Cursor sends them once per native conversation (again after compaction), so a live one keeps the section it opened with until it reopens or compacts; restarting Claude for this alone would end its background work. The lead's `delegate_task` calls are still checked against the thread's current flag, so a stale section can only produce a refused auto target, never an unrouted child.

Evals come first, per `evals/README.md`: cases where an Auto lead must use auto targets, must not over-delegate a one-line fix, must isolate parallel writers; and controls where a manual thread must still refuse to switch.

### 10. Settings

`ServerSettings.autoMode: { policy, maxConcurrentAgents, excludedProviderInstanceIds, modelTiers }`, with `policy` overridable per project. `defaultModelRouting` may be set at server and project level so new threads start in Auto. Policies only change router weights and the lead's default tier; there is one code path.

Precedence, resolved at each routing call so existing threads follow settings changes: the thread's own `modelRouting.policy` (set only by `tempo_thread_launch`, `create_threads` or a scheduled task; the picker writes `{ mode: "auto" }`), then the project's `autoModePolicy`, then `autoMode.policy`. `routeAuto` falls back to `resolveProjectAutoModePolicy`. `defaultModelRouting` carries only the mode, and `autoModePolicy` joins the project-scoped key handling so project settings can show and reset it.

New-thread defaults: the most specific level that sets `defaultModelSelection` or `defaultModelRouting` decides both, and a project routing of null means manual. One resolver in `packages/shared` serves web and mobile; a draft's explicit choice wins, and Auto is sticky like a model.

Mobile offers Auto in the thread settings sheet, the new-task flow and the scheduled-task model picker. Policy, cap, exclusions and default routing are edited on web and desktop only, as default models are today; mobile honors them.

`fallbackModelSelection` keeps working for manual threads. It is not removed.

## Risks / Trade-offs

- [Lead over-delegates and burns quota] → the concurrency cap, the "do small tasks yourself" instruction with eval controls, and the scarcity rule.
- [Tier metadata is thin for many providers, so Auto is only "smart" for Codex, Claude and Antigravity at first] → stated plainly in reasons and docs; unknown-tier models still work as standard workers. This is the honest state of provider metadata.
- [Bundled tiers go stale when a provider ships a model] → new models absent from the manifest are unknown, which is safe, and the manifest is already updated per release.
- [Usage percentages lag by up to five minutes] → live turn events already refresh them; a reroute covers the case where a child hits a limit the snapshot missed.
- [Instruction change shifts behavior on manual threads] → the Auto section is only appended to Auto threads, and control evals guard the manual path.
- [Reroute restarts a child that had side effects not visible as turn items] → restart only when the run produced no work items (decision 7 lists the allowed ones); otherwise surface the failure.
- [Client preview omits server-only inputs (per-instance adapters, workspace models)] → the preview is advisory, runs only for unresolved drafts, and the server routes authoritatively.
- [Two agents editing one checkout] → instruction plus eval; not enforced by the server in this change.
- [Rejecting at the cap frustrates a lead that wanted five parallel agents] → the cap is a setting; the rejection text says exactly what to do next.

## Migration Plan

Additive. New optional schema fields decode as absent on existing data; one migration adds nullable projection columns. Ship the router and tier first (no behavior change), then the thread flag and picker, then auto delegation with its instructions behind the thread flag. Rollback at any step is clearing `modelRouting`; threads keep their concrete model.

## Resolved Questions

Confirmed by the maintainer on 2026-11-25:

1. **No pre-classification call.** The lead is chosen from policy alone. Revisit if users report Balanced spending frontier quota on trivial questions.
2. **One lead model per thread.** Auto does not re-route the lead between turns.
3. **Reject at the concurrency cap.** No queue in this change.
4. **No per-role model preferences in settings.** Revisit after seeing how the router behaves.
5. **Default cap is 4 concurrent agents.**

Auto is presented as an option inside the model picker, alongside the models, not as a separate control.
