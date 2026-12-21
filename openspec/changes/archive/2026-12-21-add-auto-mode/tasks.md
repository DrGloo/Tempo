## 1. Preparation

- [x] 1.1 Read `docs/internals/01_architecture.md`, `02_effect-services.md`, `03_providers.md`, `10_web-ui.md`, `14_i18n.md`, `15_testing.md`, `16_performance-regressions.md` and `evals/README.md` before touching their areas

## 2. Model tier

- [x] 2.1 Add optional `tier` (`frontier | standard | fast`) to `ServerProviderModel` in `packages/contracts/src/server.ts`
- [x] 2.2 Add tier to the bundled manifest entries for Codex, Claude and Antigravity and carry it through `ModelManifest` / `ModelCatalog`
- [x] 2.3 For each remaining driver (cursor, grok, fx, opencode, kiro, pi, muse, acpRegistry) check whether its catalog source reports a usable tier signal; populate it or leave it absent, and record the decision in that driver's status test
- [x] 2.4 Tests: manifest-listed model has a tier; runtime-only and custom models have none; picker order and defaults unchanged

## 3. Router

- [x] 3.1 Add router input, result, reason-code and policy types to `packages/contracts`
- [x] 3.2 Implement the hard filter in `packages/shared`, reusing `exhaustedUsageWindow`, `isProviderAvailable` and `resolveProjectProviderInstanceEnabled`
- [x] 3.3 Implement headroom derivation with known, stale and unknown states
- [x] 3.4 Implement scoring (tier fit, headroom, continuity), the frontier scarcity rule, policy weights and deterministic tie-breaks, with a rationale comment per weight and threshold
- [x] 3.5 Implement the review rule (exclude the author's model when another candidate qualifies)
- [x] 3.6 Build mocked provider fixtures: several providers, one provider, none, unauthenticated, exhausted, reset-in-past, no usage data, stale usage, unknown tier, sentinel-only models
- [x] 3.7 Unit tests covering every scenario in `specs/auto-model-routing/spec.md`
- [x] 3.8 Lead routing: role `lead` uses no tier filter and the scarcity rule whatever the demand; delegated `deep` keeps the frontier minimum; fall back to `resolveProjectAutoModePolicy` when no policy is passed
- [x] 3.9 Extend `AutoRouteInput` and the filter: `supportedAdapterInstanceIds` replaces `supportedAdapterDrivers`; `runtimeMode`, `interactionMode` and `staleAfterMs` inputs; `providerModelPreferences` in the settings Pick; filter reasons `incompatible_version` (advisory `broken` only), `hidden`, `interaction_mode_unsupported`, `runtime_mode_unsupported` (explicit runtime mode only), `no_models`; reason codes `runtime_mode_reduced` and `all_providers_excluded`
- [x] 3.10 Extract `applicableUsageWindows(provider, model)` in `packages/shared/src/usageLimits.ts` and use it for both `exhaustedUsageWindow` and `deriveAutoRouteHeadroom`; score `probeFailed` reports from their windows
- [x] 3.11 Match the review author by driver and model slug; make `RoutingDecisionReroute.reason` a closed literal (`usage_limit`, `provider_unavailable`)
- [x] 3.12 Tests for the scenarios added to `specs/auto-model-routing/spec.md`

## 4. Thread routing flag

- [x] 4.1 Add `modelRouting` to the thread, `thread.create`, `message.dispatch`, `ThreadLaunchInput` and scheduled-task schemas, and a `routing` decision struct to runs
- [x] 4.2 Add `autoMode` settings (`policy`, `maxConcurrentAgents`, `excludedProviderInstanceIds`) and `defaultModelRouting` to `ServerSettings`, with the project-level policy override
- [x] 4.3 Add the persistence migration for the new nullable projection columns, plus a nullable `model_routing` column on `scheduled_tasks`
- [x] 4.4 Resolve Auto to a concrete selection at first dispatch in the orchestrator, record the decision, and surface a blocked result to the user without contacting a provider (only for threads with no prior run, no `forkedFrom` and no subagent lineage; the dispatch's `modelSelection` is a preview and is replaced)
- [x] 4.5 Add the command to set and clear Auto on an existing thread via `createEnvironmentRpcCommand`, declared in `CLIENT_GUARDED_RPC_SCOPES` (correction: `thread.model-routing.set` travels through `dispatchCommand`, already `orchestration:operate`, so no `CLIENT_GUARDED_RPC_SCOPES` entry is possible or needed; gate the Auto option with the model-selection `permissionAtom`)
- [x] 4.6 Accept Auto in `ThreadLaunchService`, `tempo_thread_launch`, `create_threads` and scheduled tasks (route before `assertProviderInstanceEnabled` and runtime-mode clamping; test that an MCP update keeps Auto)
- [x] 4.7 Server tests for `specs/auto-mode-threads/spec.md`: first dispatch, blocked, stays on one model, leave and re-enter Auto, manual thread with fallback unchanged
- [x] 4.8 Add an optional `autoMode` boolean to `ServerConfig`, following the `secretProviderSettings` pattern
- [x] 4.9 On a blocked lead route, refresh once the instances filtered for status and route again before recording the blocked run (`routingBlocked` + `auto_routing_blocked` error item, per design decision 1); keep it out of usage-limit auto-resume; report blocked reasons in `tempo_thread_launch` / `create_threads` results
- [x] 4.10 Clear `modelRouting` in `thread.model-selection.set` when instance or model changes and in `provider.switch`, never on options-only changes or server resolution writes; add `modelRouting` to the `tempo_thread_configure` read result
- [x] 4.11 Strip `modelRouting` in `makeSubagentChildThread`; keep it in `ThreadForkService`; tests for delegated, native-subagent and fork paths
- [x] 4.12 Inherit `modelRouting` with the model in `tempo_thread_launch`, `create_threads` and `schedule_task` create; apply default routing on caller-less defaults but not for `delegatedFrom` launches or workflow agent steps; scheduled-task upsert keeps routing when omitted and clears on null; receipt retries reuse the committed selection
- [x] 4.13 Scheduled tasks: routing applies to `new_thread` runs and the run that creates a bound thread; record blocked runs with a structured reason-code field beside `lastRunError`
- [x] 4.14 One shared new-thread default resolver for model and routing (most specific level decides both, project null means manual), used by web `useHandleNewThread` and `seedDraftModelSelection` and mobile `modelOptions`

## 5. Auto delegation

- [x] 5.1 Add eval cases to `evals/mcp-tool-use` first and confirm they fail on current text: Auto lead uses auto targets, does a one-line fix itself, isolates parallel writers, requests review; controls for manual threads never switching unasked
- [x] 5.2 Add the auto target variant to the `delegate_task` schema and description in `packages/contracts/src/orchestratorMcp.ts`
- [x] 5.3 Route auto targets in `OrchestratorMcpService.resolveTarget`; reject on manual parents, on subagent callers, and when mixed with explicit fields (including `options` and `environmentId`, checked before the remote forward)
- [x] 5.4 Enforce the concurrency cap per root thread in `delegateTask` with the `concurrency_limit` failure and `next` guidance (correction: per Auto lead thread, counted in the `delegated_task.request` and `delegated_task.remote.request` deciders under the parent's lock; skipped for receipt retries)
- [x] 5.5 Add `routing` to `OrchestrationV2Subagent`, write it with the delegation events, and extend the migration from 4.3
- [x] 5.6 Implement the single reroute for children that fail before producing a turn item, with the failed instance excluded (per the qualifying-failure rule and mechanics in design decision 7: decided in finalization under the parent's lock, one idempotent command keyed on the failed run id)
- [x] 5.7 Add the Auto block to the `orchestrator_capabilities` result
- [x] 5.8 Add the Auto instruction section to `orchestrationInstructions.ts`, appended only for Auto threads, under 4,000 bytes, across every delivery path (Claude, Codex, Cursor, OpenCode, Pi, ACP)
- [x] 5.9 Server tests for `specs/auto-delegation/spec.md`: auto target, mixed target, manual refusal, review independence, cap, depth, reroute once, no restart after work, mode ceiling, restart recovery, stop
- [x] 5.11 Update the `OrchestratorMcpAutoTarget` description to list `options` and `environmentId` as exclusive; reject `target.auto` on `create_threads` and `tempo_thread_launch`, and `modelRouting` auto from subagent or `delegatedFrom` callers
- [x] 5.12 Drop `routing` from follow-up tasks in `recordSubagentFollowup`; keep a rerouted failed run out of usage-limit auto-resume
- [x] 5.13 Pass the delegated run's runtime mode (and the explicit `runtimeMode` as a filter) and interaction mode to the router
- [x] 5.14 Server tests for the scenarios added to `specs/auto-delegation/spec.md`: parallel calls at the cap, fork cap, receipt retry, auto with `environmentId`/`options`, child `create_threads`, reroute across restart, cancel before reroute, worktree-prep failure, credential siblings, follow-up without routing

## 6. Web client

- [x] 6.1 Add shared Auto state and the client-side router preview to `packages/client-runtime` (persist Auto in drafts and sticky state: `composerDraftStore`, `seedDraftModelSelection`, the `createThread` command; no preview on resolved threads or before snapshots load; offer Auto only when `ServerConfig.autoMode` is set)
- [x] 6.2 Add Auto as an option in the model list of `ProviderModelPicker` / `ModelPickerContent` and show "Auto · <model>" in `ComposerFooterControls` (Auto row first, with its own `$context`; exclusive of multi-select; no effort column or `composer.effort` before resolution; name the provider when the model is a provider-side router; no fallback banner on Auto drafts)
- [x] 6.3 Make Auto reachable from the command palette and the picker keybinding
- [x] 6.4 Show role and translated routing reason in `ThreadRelationshipsControl` rows and `SubagentTooltipContent`, including the rerouted state
- [x] 6.5 Add Auto settings (policy, cap, excluded providers) to the settings panels, and Auto as a choice in `ProjectDefaultsSettings` and `ScheduledTasksSettings` (the default Model row treats `defaultModelSelection` and `defaultModelRouting` as one setting: both in `settingKeys`, Reset clears both, mixed if either differs, picking a model writes routing null, routing written whole never merged; add `autoModePolicy` to project-scoped key handling; say "provider default" instead of "automatic" for a null model; bound scheduled tasks show routing read-only; test that resetting a project row shows the inherited Auto)
- [x] 6.6 Show the blocked state with per-provider reasons in the composer
- [x] 6.7 Browser tests for selecting Auto, leaving Auto, the blocked state and the agent reason row

## 7. Mobile client

- [x] 7.1 Add Auto to `modelOptions.ts`, `ThreadSettingsSheet` and `ComposerModelControl` (persist Auto in `use-composer-drafts` and `new-task-flow-provider`; use the shared default resolver; label with a `$context` distinct from the permission mode; offer only when `ServerConfig.autoMode` is set)
- [x] 7.2 Show role and routing reason in `SubagentRow` and `ThreadAgentsSheet`
- [x] 7.3 Add Auto settings and Auto in the scheduled-task picker screens (scope: Auto in the thread settings sheet, new-task flow and scheduled-task model picker only; policy, cap, exclusions and default routing stay web and desktop, per design decision 10)

## 8. Copy, docs and verification

- [x] 8.1 Add translations for all new copy in `apps/web` and `apps/mobile`; run `vp run i18n:generate` and `vp run i18n:check` (include `AUTO_MODE_POLICY_COPY`, `AUTO_ROUTING_ROLE_COPY` and filter-reason copy in `packages/shared/src/autoRoutingCopy.ts`; make the "rerouted" copy cover provider outages too)
- [x] 8.2 Write the `docs/user/` page for Auto mode: what it does, policies, what "unknown" means, how to see and stop agents
- [x] 8.3 Add a short `docs/internals/` note on why routing is a flag beside the selection and why the router has only three scoring terms; correct the manifest-refresh claim in `03_providers.md`
- [x] 8.4 Check the wire budget impact of the new fields against `16_performance-regressions.md`
- [x] 8.5 Walk the "Hit every surface" list in AGENTS.md and note which entries applied
  - Entry points: composer picker, command palette and picker keybinding, Settings (Threads → New threads, project defaults, scheduled tasks), Agents panel. All applied.
  - Clients: web and desktop share the web UI. Mobile has the thread settings sheet, composer control, agents sheet, blocked notice, scheduled tasks and the timeline label. Mobile has no Auto settings rows (policy, cap, excluded providers), as the user docs say.
  - Providers: every adapter only ever receives a concrete model. A tier comes from the bundled manifest (Codex, Claude, Antigravity). Other drivers have none, and their status tests record that.
  - Agents: `tempo_thread_launch`, `create_threads`, scheduled tasks, `delegate_task` `target.auto` and `orchestrator_capabilities` all go through the AutoRouter service.
  - Contracts: all wire changes are in `packages/contracts`. `ServerConfig.autoMode` gates older servers.
  - Reverse states: leave and re-enter Auto, Choose a model from the blocked notice, dismiss the notice, stop a single agent or the whole team.
  - Connection modes: routing runs on the host server. Clients only preview and render the server's decision, so LAN, Tailscale and SSH behave like local.
  - Languages: web and mobile catalogs are generated and `i18n:check` passes. Marketing does not apply.
  - Docs: `docs/user/auto-mode.md`, the Auto routing section in `docs/internals/03_providers.md`, and links from README, docs/README and install.
- [x] 8.6 Run `vp run typecheck` and `vp run check:changed`
  - Typecheck, format, lint, knip and the React Compiler check pass.
  - These failures also happen on main or come from the local environment (Node 24.5 instead of 26.13.1 for `statement.stat`):
    - DelegatedCompletionDelivery: usage-limit follow-up
    - Orchestrator.control-reads: 2 tests
    - ProjectionStore: turn-item window
    - evals/mcp-tool-use run.test: 2 grader tests
    - flaky web ChatView: rightPanelOpen
- [x] 8.7 Verify the web flow with Replay (dev) and check mobile Auto routing, model selection and blocked-state recovery at the component and logic level.
  - Web: done on Replay (dev). Choosing Auto, the routed model in the composer, leaving and re-entering Auto, the blocked notice with per-provider reasons, and Choose a model clearing the notice all worked. The Agents panel was checked live in 8.8.
  - On 2026-12-21, all 28 tests in autoMode, modelOptions and AutoRoutingBlockedNotice passed under each of the iOS and Android test configurations. The live mobile pass remains deferred under the native verification waiver. No physical device or simulator was used.
- [x] 8.8 One live end-to-end run with two real providers on their cheapest models; report which validation was mocked and which was live. It also stands in for the paid eval run removed from 5.10: on a real Auto thread, check that the lead does a one-line fix itself, delegates separable work with `target.auto`, uses worktree isolation for parallel writers, asks for a review, and that a manual thread still refuses to switch an unavailable model
  - Live, 2026-11-26. Providers: OpenCode (free `deepseek-v4.1-flash-free` and `mimo-v2.6-flash-free`) and Claude Haiku 5.5. Policy: Cost efficient. Every other provider was excluded. Project: a scratch repo.
  - Lead routing: Auto picked OpenCode DeepSeek for the lead. The recorded decision was lead / standard demand, with reasons `unknown_capability` and `unknown_usage`, and 3 of 50 candidates left. Haiku lost 35.2 to 36 because Claude's weekly window had 38% left, and unknown usage counts as 50%.
  - One-line fix: the lead did it itself and started no agents.
  - Small feature (three edits): the lead did it itself. The Auto section allows this.
  - Larger feature, with backend and frontend stated to be independent:
    - The lead built both parts itself. It did not split them across parallel agents with worktree isolation.
    - It then delegated a review with `target.auto` and `role: "review"`. The router put the review on MiMo with reason `review_independence`.
    - The result was delivered, the lead woke, fixed every finding, and all 30 tests passed.
    - The Agents panel showed the role, the model and "Reviewing with a different model than the author".
  - Manual Haiku thread asked to delegate to Codex `gpt-6-luna` (not installed): it reported that and did not switch.
  - Manual Haiku thread calling `target.auto`: failed with `target_required` and no child was created.
  - Not exercised live: parallel implementation agents with worktree isolation, the concurrency cap, and reroute after a failed start. Server tests and browser tests cover these with mocks.
  - Follow-up, same day: the Auto section now says to delegate parts that can be built independently. On a rerun the same free lead started a backend agent, a frontend agent and a review agent, all with `target.auto`. The two writers shared the checkout; neither asked for worktree isolation.
  - Follow-up: the isolation bullet now says to pass `isolation: "worktree"` on every parallel writer, even when files do not overlap. Rerun on OpenCode `big-pickle` (free) with two agents requested: the backend and frontend agents each ran in their own worktree, the lead integrated both, and a review ran on `hy4-flash-free` in the shared checkout. Tests passed.
  - Seen with Haiku as the only usable model: the lead did a small app itself, and when asked for two agents, `target.auto` at `standard` was refused because Haiku is fast tier. The lead reported the blockers and did not switch.
  - Follow-up: a blocked launch that asked for a worktree now records it on the blocked run, so later sends queue until the worktree exists. Checked live: the blocked launch created its worktree, and the next send routed and started inside it.
  - Follow-up: if that worktree setup fails or a restart cuts it short, the next message a client sends starts it again, and the queued message runs once it is ready. Covered by a server test; not run live.

## Deferred

- The paid `evals/mcp-tool-use` runs for the Auto delegation cases (formerly 5.10) need an Anthropic API key or a Codex proxy that this setup does not have. The cases and their grader tests are committed and run in CI (`evals/mcp-tool-use/run.test.ts`); run the cases per `evals/README.md` before changing the Auto instruction text again.
