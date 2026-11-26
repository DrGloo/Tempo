## Why

Tempo users with several providers connected must pick a provider, model and effort for every thread, and an agent that delegates must name each child's model by hand. The pieces that could decide this already exist (live model catalogs, per-provider usage windows, cross-provider `delegate_task`, worktree isolation, the Agents panel) but nothing joins them. Auto mode lets a user submit a task and have Tempo choose the lead model and the model for each delegated agent from what that user can run right now.

## What Changes

- Add **Auto** as a choice in the model picker (web composer, mobile thread settings, project and server defaults, scheduled tasks, `tempo_thread_launch`). A thread in Auto keeps a concrete model selection; Auto only decides who chooses it.
- Add a **model router**: a pure function that takes the provider snapshots, usage windows, a role, a demand level and a policy, filters out candidates that cannot run, scores the rest, and returns a choice with machine-readable reasons.
- Add a **model tier** (`frontier`, `standard`, `fast`, or unknown) to model entries, sourced from provider metadata and the bundled manifests. Unknown stays unknown.
- Let `delegate_task` take an **auto target**: the lead agent states the child's role and demand, and the server picks the provider and model. Explicit targets keep working unchanged.
- Add an **Auto-mode section to the agent instructions** so the lead plans, delegates with the smallest useful team, uses a different model for independent review where one is available, and consolidates results.
- Add deterministic guard rails for Auto threads: a cap on concurrently running delegated agents, no auto delegation from children, and one bounded reroute when a child fails on a usage limit or provider outage before doing work.
- Record each routing decision on the run or delegated task and show it: "Auto · <model>" in the composer, and the role, model and reason per agent in the Agents panel.
- Add Auto settings: policy (Balanced, Quality, Speed, Cost efficient; Balanced by default), the concurrency cap, and providers to leave out.
- Replace `fallbackModelSelection`'s resolver with the router for threads in Auto. Manual threads keep today's behavior exactly.

Not in this change (see design.md for reasons): a server-side DAG engine, dollar cost estimates and budgets, automatic merging of child worktrees, routing across linked machines, and any telemetry.

## Capabilities

### New Capabilities

- `model-profiles`: the tier and known-limit metadata each model entry carries, where it comes from per provider, and how unknown is represented.
- `auto-model-routing`: candidate filtering, usage-aware scoring, execution policies, and the explanation attached to every choice.
- `auto-mode-threads`: selecting, persisting, resolving and leaving Auto on a thread, across every entry point and client, and its settings.
- `auto-delegation`: auto targets on `delegate_task`, team-formation instructions for the lead, concurrency and depth limits, rerouting on failure, and visibility of routing decisions.

### Modified Capabilities

None. `openspec/specs/` has no existing specs.

## Impact

- **Contracts** (`packages/contracts`): `ServerProviderModel.tier`; a `modelRouting` field on thread, thread-create, launch and settings schemas; an auto variant of the `delegate_task` target; a routing-decision struct on runs and subagents; Auto settings in `ServerSettings` and project overrides.
- **Shared** (`packages/shared`): the router, next to `exhaustedUsageWindow` and `resolveNewThreadModelSelection`, which it reuses.
- **Server** (`apps/server`): `ModelManifest`/`ModelCatalog` and provider status builders (tier), `OrchestratorMcpService.resolveTarget` and `delegateTask` (auto target, cap, depth), `Orchestrator` (routing events, reroute), `ThreadLaunchService`, scheduled tasks, one persistence migration for the new projection columns.
- **Model-facing text**: `orchestrationInstructions.ts`, the `delegate_task` and `orchestrator_capabilities` descriptions and schemas. Requires new `evals/mcp-tool-use` cases, including controls proving manual threads still never switch models unasked.
- **Clients**: web picker and composer footer, Agents panel, settings panels; mobile model options, thread settings sheet, agents sheet; shared state in `packages/client-runtime`. Translations for all new copy.
- **Providers**: every driver gets a decision. Drivers with a V2 adapter are candidates; drivers with no usage data or no tier metadata are candidates marked unknown.
- **Docs**: a `docs/user/` page for Auto mode; a short `docs/internals/` note on the router's scoring rationale; fix the stale manifest-refresh claim in `03_providers.md` if touched.
- **No new dependencies, no network calls, no telemetry.** Routing history stays in the local event store.
