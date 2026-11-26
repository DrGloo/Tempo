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
- **Routing to linked machines.** Candidates are the thread's own environment.
- **Pause, and reassigning a running agent.** Stop and re-delegate cover it.
- **A model call to classify the user's request.** See decision 5.
- **Telemetry or analytics leaving the machine.**

## Decisions

### 1. Auto is a routing flag beside the model selection, not a sentinel model

A thread gains `modelRouting: { mode: "auto", policy? } | undefined`. `modelSelection` stays a concrete `{ instanceId, model, options }` at all times.

_Why:_ every consumer of `modelSelection` (adapters, picker, token usage, limit recovery, sticky selections) keeps working without learning a sentinel. `03_providers.md` already warns that the `"Default"` sentinel must never reach a provider; a second sentinel repeats that trap. Leaving Auto is just clearing the flag, and the thread keeps the model it was on.

_Alternative rejected:_ `instanceId: "auto"`. Smaller diff, but every decode site needs a guard and a missed one sends "auto" to a CLI.

### 2. The router is one pure function in `packages/shared`

```
route({ providers, settings, projectId, now, role, demand, policy, exclude? })
  -> { selection, reasons[], considered, alternatives[] } | { blocked, reasons[] }
```

It lives beside `exhaustedUsageWindow` and reuses it. Server and both clients can call it, so the picker can preview "Auto · Sonnet 5.5" before sending without a round trip, and the server stays authoritative at dispatch.

Stages:

1. **Hard filter.** Drop a candidate when its instance is disabled, not installed, unauthenticated, in error, unavailable, has no V2 adapter, is turned off for the project, is in the user's Auto exclusion list, has an exhausted usage window for that model, is legacy, or is below the role's minimum tier. These are the same checks `providerConstraints` and `resolveNewThreadModelSelection` make today.
2. **Score** the survivors on three terms: tier fit for the demand, usage headroom, and continuity (same instance as the parent, which avoids a cold provider start and keeps options inheritable).
3. **Tie-break** by the provider's `isDefault` model, then by stable instance order, so results are deterministic.

_Why three terms and not the ten in the request:_ reliability, latency, context size and tool access have no data source in Tempo today. A weight with no input behind it is the arbitrary scoring the request itself forbids. Terms get added when a real signal exists.

### 3. Model tier is the only new capability metadata

`ServerProviderModel.tier?: "frontier" | "standard" | "fast"`. Sources, in order: the provider's own metadata where it has any; the bundled manifest for Codex, Claude and Antigravity (which already carries per-model status and release dates); otherwise absent.

An absent tier means unknown. The router treats unknown as eligible only for `standard` demand and ranks it below a known `standard` model, and says so in the reasons. A provider whose only model is the `"default"` sentinel (fx, Kiro, Pi, ACP Registry) is therefore usable as a worker and never auto-selected for a role that needs `frontier`.

_Alternative rejected:_ inferring tier from model names (`haiku`, `mini`, `flash`). The request forbids it and it rots with every release.

_Alternative rejected:_ user-editable tiers per model. Worth adding if unknown-tier providers turn out common in practice; not before.

### 4. Usage headroom is derived from windows that already exist

Headroom for a candidate is `100 - max(usedPercent)` over the windows that `exhaustedUsageWindow`'s per-driver rules say apply to that model. It has three states: known (with `checkedAt` freshness), stale (older than two probe intervals; treated as known but flagged in reasons), and unknown (the provider reports no usage, or the probe failed).

Unknown headroom scores as a fixed middle value: below a provider known to have room, above one known to be nearly spent. It is never read as unlimited. No new probes are added; the router reads the snapshot the registry already keeps fresh and that live turns already update.

A scarcity rule protects strong models: when a `frontier` model's headroom is under a threshold, `standard` and `fast` demand tasks do not select it if any other candidate passes the filter. `frontier` demand still may.

### 5. The lead classifies; the server does not call a model to do it

The lead model for a new Auto thread is chosen from policy alone: Balanced and Quality pick the best-scoring `frontier` candidate; Speed and Cost efficient pick `standard`. The lead then states `role` and `demand` on each `delegate_task`. That is model-based classification with zero extra calls, made by the agent that has read the code.

_Trade-off:_ a trivial question in Balanced mode is answered by a frontier model. Accepted for now: the scarcity rule in decision 4 already steps the lead down when the frontier model is running low, and users who care choose Cost efficient.

_Alternative considered:_ classify the first message with `TextGeneration` on a cheap model. It adds a second or more before the first token, a failure mode, and a model call per thread. Decided against for this change; see Resolved Questions for the trigger to revisit.

### 6. `delegate_task` gains an auto target

`target: { auto: { demand: "light" | "standard" | "deep" } }` alongside the existing explicit fields, mutually exclusive with `providerInstanceId`, `driverKind` and `model`. `role` already exists. `resolveTarget` calls the router with the parent's policy.

Role-specific rule: for `role: "review"` the router excludes the model that wrote the work (the parent's, or the sibling named in an optional `independentOf` task id) when another candidate passes the filter, so independent review means a different model where the user has one.

Auto targets are accepted only when the parent thread is in Auto. On a manual thread the call fails with a message telling the agent to name a target, so manual behavior and its evals are untouched.

`orchestrator_capabilities` on an Auto thread returns an `auto` block (policy, cap, running count, tiers available) and still lists providers, so the lead can see the team it could form without choosing models.

### 7. Guard rails are deterministic server checks

- **Concurrency.** At most `maxConcurrentAgents` (default 4) delegated tasks may be non-terminal under one root thread. A call past the cap fails with `concurrency_limit` and a `next` telling the lead to continue after a completion wake. Rejecting is chosen over queueing because a queue needs new persisted state, recovery and UI, and the lead already handles "wait for a child".
- **Depth.** A subagent thread cannot use an auto target. Explicit targets from children keep today's behavior.
- **Reroute.** When a child run started from an auto target fails with class `usage_limit` or a provider-unavailable class before any turn item was produced, the server routes once more with the failed instance excluded and the same minimum tier, restarts the task on the new model, and records both decisions. One reroute per task. If nothing passes the filter the task fails with the blocker text and the lead decides. A child that failed after doing work is never restarted, to avoid duplicate edits.
- **Mid-thread lead exhaustion.** Unchanged: `OrchestrationV2LimitRecovery` already handles it. Auto threads may additionally be offered a switch through the existing `provider.switch` path; no silent mid-conversation switch in this change.

### 8. Routing decisions are events, shown where agents already appear

A `routing` struct (`policy`, `role`, `demand`, reason codes, counts of candidates considered and filtered, `reroutedFrom?`) is stored on the run for the lead and on `OrchestrationV2Subagent` for children. Reason codes are a closed enum translated on the client, so explanations are localized and cannot contain invented comparisons.

Display: composer footer shows "Auto · <model>"; the Agents panel row and tooltip (web) and `SubagentRow` (mobile) add a one-line reason. Wire cost is a few short fields per run and per subagent, on rows already sent.

This is the whole observability story. It lives in the local event store, is inspectable per thread, and nothing is sent anywhere.

### 9. Auto instructions are a separate section, sent only to Auto threads

A new section in `orchestrationInstructions.ts`, appended when the thread is in Auto, under Codex's 4,000-byte per-section limit. It covers: do small tasks yourself; delegate with `target.auto` and never pick models; smallest useful team; use `isolation: "worktree"` when two agents would edit the same checkout; get a `review` agent for non-trivial changes; consolidate and report. The base section's "Never switch unasked" stays word for word for manual threads.

Evals come first, per `evals/README.md`: cases where an Auto lead must use auto targets, must not over-delegate a one-line fix, must isolate parallel writers; and controls where a manual thread must still refuse to switch.

### 10. Settings

`ServerSettings.autoMode: { policy, maxConcurrentAgents, excludedProviderInstanceIds }`, with `policy` overridable per project. `defaultModelRouting` may be set at server and project level so new threads start in Auto. Policies only change router weights and the lead's default tier; there is one code path.

`fallbackModelSelection` keeps working for manual threads. It is not removed.

## Risks / Trade-offs

- [Lead over-delegates and burns quota] → the concurrency cap, the "do small tasks yourself" instruction with eval controls, and the scarcity rule.
- [Tier metadata is thin for many providers, so Auto is only "smart" for Codex, Claude and Antigravity at first] → stated plainly in reasons and docs; unknown-tier models still work as standard workers. This is the honest state of provider metadata.
- [Bundled tiers go stale when a provider ships a model] → new models absent from the manifest are unknown, which is safe, and the manifest is already updated per release.
- [Usage percentages lag by up to five minutes] → live turn events already refresh them; a reroute covers the case where a child hits a limit the snapshot missed.
- [Instruction change shifts behavior on manual threads] → the Auto section is only appended to Auto threads, and control evals guard the manual path.
- [Reroute restarts a child that had side effects not visible as turn items] → restart only when the run produced no items; otherwise surface the failure.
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
