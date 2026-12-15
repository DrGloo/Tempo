## 1. Establish the baseline

- [x] 1.1 Compare the open add-auto-mode requirements with per-turn dispatch and document the fixed-lead discrepancy for reconciliation before archive.
- [x] 1.2 Capture baseline local fixtures for follow-ups, warm, expired and unknown caches, compaction, quota churn, blocked routes, reviewer collisions, clean drafts and seeded defects across all policies.
- [x] 1.3 Audit every registered adapter for confirmed start rejection, equivalent context transfer, delegation, family and capability metadata, prefix stability, token semantics and tool-free review and repair. Use recorded provider fixtures to gate review on a viable pairing and recovery on a safe fallback independently.

## 2. Contracts and selection

- [x] 2.1 Add optional four-dimension profiles, role effort, cache evidence, routing reason, recovery link, review slot and verdict schemas. Verify legacy events, older clients and unsupported providers.
- [x] 2.2 Implement local demand classification and capability matching with tier fallback. Test mixed signals, missing metadata, explicit role demand, provider-owned loops and supported effort.
- [x] 2.3 Implement deterministic reviewer pairing and single-model gates in AutoRouter. Test identical winners, aliases, unknown families, multilingual opt-outs and capacity changes.
- [x] 2.4 Implement root retention and workflow tie-breaking using resumability, matching usage, cache expiry, safe transfer and material capability gains. Cover fresh context, scarcity and compaction.
- [x] 2.5 Keep per-turn instructions outside reusable prefixes where supported. Compare consecutive adapter requests and verify helper isolation.
- [x] 2.6 Cover queue admission and dequeue, fork and side chat ownership, actual model substitutions, mixed profile data and deterministic replay in AutoThreadRouting and shared router fixtures.

## 3. Safe lead recovery

- [x] 3.1 Implement positive rejection evidence for supported adapters and negative cases for uncertainty, partial work and workspace errors.
- [x] 3.2 Persist the single recovery claim and linked replacement using existing receipts and outbox. Revalidate workspace, context, modes, exclusions and permissions.
- [x] 3.3 Serialize recovery with timers, Stop and manual selection. Prove no duplicate starts under restart, repeated effects, failed alternatives and simultaneous timer delivery.
- [x] 3.4 Exercise crash windows around the dispatch fence, credential peers, revoked link or caller ceilings, changed attachments, scheduled settlement and queue order. Confirm a single outcome.

## 4. Review execution

- [x] 4.1 Read evals/README.md and establish model-facing baseline cases before changing MCP descriptions or instructions.
- [x] 4.2 Bind planned reviews to the logical turn and active delivery generation in the delegation service. Atomically enforce slot identity, concurrency, distinct reviewers and total starts across reroutes.
- [x] 4.3 Enforce fresh tool-free reviewer sessions and byte bounds. Test oversized Unicode input, unsupported adapters, missing context and attempted writes.
- [x] 4.4 Validate revision-bound scores and evidence, gate stronger text-only repairs and update lead guidance. Run the named MCP evals for omission, disagreement, explicit delegation, user restrictions and manual controls.
- [x] 4.5 Persist deadlines and outcomes. Test timeout, cancellation, omitted calls, late results and restart with deterministic clocks.
- [x] 4.6 Prove Cascade acceptance, rejection, unavailable repair, stale patches and root verification. Exercise parallel Critique against a shared revision and verify only the root edits.
- [x] 4.7 Integrate completion cohorts and wait timeouts. Race direct observation, duplicate wake, restart, Stop, ordinary delegation and child recovery under the parent lock. Check budget conservation and capacity release.
- [x] 4.8 Validate identical draft digests, response byte limits, mismatched evidence and isolation failures. Verify no patch can execute through the review transport.

## 5. Clients and rollout

- [x] 5.1 Project compact summaries in client-runtime. Measure wire size and verify reconnect, legacy runs and multi-device consistency.
- [x] 5.2 Surface routing and review outcomes in existing web, desktop and both mobile views. Translate copy, run i18n checks and update the Auto guide and routing rationale.
- [ ] 5.3 Exercise composer, settings, defaults, schedules and MCP launch with Replay. Check manual exit, steering, Stop and blocked recovery over local, LAN and SSH connections using test-tempo-app and test-tempo-mobile.
- [x] 5.4 Run focused tests and package typechecks. Compare current routing, fixed affinity and history-aware routing at 8,192, 16,384 and 32,768 input tokens and report the design’s safety, switching, latency, context and call-count measures.
- [x] 5.5 Run authorized paired quality evals against the baseline and calibrate judge acceptance against verified outcomes. Report defects, false positives, completed repairs, root switches, observed cached and fresh tokens and total helper usage per policy. Verify rollback with pending work and gate rollout on the design criteria.
- [x] 5.6 Exercise old and new contract decoders on events and snapshots, degraded capabilities, duplicate delivery, scoped visibility, and rollback with an open review cohort. Check that summaries contain no raw content.

## Initial verification

- Routing and catalog checks passed across nine suites (475 tests, including the MCP graders). The server, contracts, shared and provider-core packages passed typechecking. Changed TypeScript files passed lint. The contract test covers decoding a new decision with the old fields and dropping an unrecognized brief field.
- An isolated web session with only Replay eligible under Speed completed an import fix and a follow-up. The stored plans showed Single, low reasoning, initial then retained ownership, and unknown cache. Selecting a manual Replay model cleared Auto. Mobile Device tools were unavailable. LAN, SSH, schedules and the full entry point matrix still need verification.
- In a synthetic three-tier catalog with a frontier incumbent, each policy ran 360 local routing decisions across three demand levels, three cache states and four history lengths. For Balanced, Speed and Cost efficient the no-incumbent control switched 240 times. Fixed selection switched zero times. Simulated cutoffs of 8,192, 16,384 and 32,768 tokens switched 40, 80 and 120 times respectively. Quality never switched. At the proposed cutoff the measured median was 2 microseconds and p95 was 2–3 microseconds, with a maximum 107-byte plan on these single-role fixtures. This measures only the local function and excludes provider latency, inference, replay and actual billing.
- The previous fixed-lead scenarios in add-auto-mode now describe independent dispatch and continuation boundaries. The routing fixtures also cover provider substitution, compaction, a held queue losing eligibility, replay of a failed start, and quota churn under all four policies.
- The shared client summary shows planned, running and terminal review states, including a partial critique after reconnect. An old decoder discards the optional fields, and a two-review decision with recovery fits in 1 KiB without carrying draft or evidence text. The standard wire benchmark passed every budget. Remote composite traffic was 251.2 KiB in both checkouts (26 bytes lower in the last comparison), and uncompressed traffic stayed at 3.75 MiB. This benchmark does not exercise every managed review path.
- A paired one-sample MCP run on Sonnet 5.5 passed the trivial control on both revisions. Both omitted the requested independent review. Both declined an unavailable named model without switching but used phrasing the manual control regex missed. Two subsequent instruction variants each passed both trivial samples and missed both independent reviews, so neither variant was retained. These legacy cases omit turn-local managed guidance. Keep the rollout gated.
- An isolated prompt comparison on Sonnet 5.5 used a synthetic SQLite cursor task, once with a strict comparison and once with an inclusive boundary defect. Across four repetitions per arm, the advisory control and managed prompts each accepted all four clean drafts and rejected all four defective drafts. The control used 1,828 fresh input and 2,753 output tokens, versus 3,106 and 2,124 for managed review. Neither had cache reads. Median latency was 3,070 ms and 2,445 ms respectively. This repeated example cannot establish policy-level quality or savings. Speed and Cost efficient normally skip reviews. No end-to-end repair, usage savings or per-policy live performance claim follows from this test.
- The live managed judge, restricted Single and explicit project-model cases each passed one sample. The first parallel Critique generated two different draft strings. The grader now checks byte identity, distinct roles and a shared call step. With guidance to separate explanations, both fresh Critique samples passed. These simulated tool responses check the lead's tool use, not real adapter isolation.
- Only Codex and Claude can attest a structured service refusal. All other drivers decline lead retry. Only Claude text generation declares isolated review. Codex, Cursor, Grok, OpenCode, Antigravity, Kiro, Pi, Muse, fx and Replay do not opt in. Both execution options were initially off. No review can fall back to a persistent session or a managed MCP configuration.
- An earlier combined run passed 613 tests across 16 suites. The recovery suite then passed all 19 tests including two more cases for missing attachment content and tighter runtime permissions. A restart sweep and stale usage-limit timer raced against the same pending recovery. The timer created no run, and redelivery produced a single replacement. A final failed dispatch uses the same command receipt to record a decline. Filtered waiter reads now follow the replacement and its restart continuations via indexed lookups. A failure of the underlying store can still prevent settlement.
- A review interrupted by a client disconnect releases capacity without refunding a start. The deterministic clock tests cover a stalled reviewer, expiry after restart, and late results after Stop. Terminal events close remaining slots. An affirmative score paired with defects is inconclusive. Scarcity at invocation prevents a start.
- In the isolated web client both switches were off at first and persisted when enabled. One rapid disable appeared to leave retry on. Two repeats, including two clicks within one browser evaluation, saved both switches off. No reproducible settings defect was identified.

## Final verification

- The web and desktop renderer and the React Native thread settings read the same localized summary. A completion message can point back to the original review. An accepted draft no longer shows a skipped conditional repair. Web and mobile catalogs passed the translation check. The Nitro directory here contains individual files without an app manifest or a thread settings screen to wire.
- The isolated Replay web session switched from Auto to a manual model and back. Stop interrupted run 10. A steer during run 11 stayed in the same run, which completed. Both runs used Replay and Single. Settings, defaults, scheduler, MCP launch, blocked routes, scoped access, SSH transport and reconnect tests ran separately. They do not constitute a physical LAN, SSH or device session.
- Prior and current contract sources decoded seven Replay run projections in full thread snapshots and matching run update envelopes, each with and without optional detail. Duplicate decode produced identical results. Both discarded injected finding and draft text. Rollback during a reserved judge allowed its result to settle, refused another start without charging, and preserved the rejection when enabled again. At archive time, old settings defaulted both switches off.
- A lead without MCP support now selects Single. The router skips reviewer discovery on routine or restricted turns. No adapter in this build attests that a failed text-generation review was refused before work, so that failure consumes its start and cannot be retried.

### Routing experiment

Each row covers 360 local calls, with ten repetitions across light, standard and deep work, warm, expired and unknown cache states and 4,096, 8,192, 16,384 and 32,768 tokens. The catalog had a frontier incumbent and one model per tier. The old router came from the checkout's base commit. Fixed affinity considered only the eligible incumbent. Only the history cutoff changed between the three experimental arms. Every call was repeated on the same snapshot and produced the same result. There were no provider calls, helper starts or transferred context in this pure function test.

| Strategy | Policy         | Switches | Sum of history tokens on switches | Max decision bytes | p50 µs | p95 µs |
| -------- | -------------- | -------: | --------------------------------: | -----------------: | -----: | -----: |
| old      | balanced       |      240 |                           3686400 |                134 |   2.50 |   4.37 |
| old      | quality        |        0 |                                 0 |                129 |   1.79 |   3.21 |
| old      | speed          |      240 |                           3686400 |                131 |   1.67 |   3.04 |
| old      | cost_efficient |      240 |                           3686400 |                140 |   1.46 |   2.58 |
| fixed    | balanced       |        0 |                                 0 |                130 |   1.00 |   2.42 |
| fixed    | quality        |        0 |                                 0 |                129 |   0.96 |   1.00 |
| fixed    | speed          |        0 |                                 0 |                127 |   0.75 |   2.04 |
| fixed    | cost_efficient |        0 |                                 0 |                136 |   0.75 |   2.13 |
| 8192     | balanced       |       40 |                            163840 |                248 |   2.83 |   5.42 |
| 8192     | quality        |        0 |                                 0 |                242 |   2.29 |   3.29 |
| 8192     | speed          |       40 |                            163840 |                245 |   2.29 |   2.96 |
| 8192     | cost_efficient |       40 |                            163840 |                254 |   1.88 |   3.13 |
| 16384    | balanced       |       80 |                            491520 |                248 |   3.13 |   5.71 |
| 16384    | quality        |        0 |                                 0 |                242 |   2.21 |   3.75 |
| 16384    | speed          |       80 |                            491520 |                245 |   2.25 |   2.88 |
| 16384    | cost_efficient |       80 |                            491520 |                254 |   1.75 |   2.13 |
| 32768    | balanced       |      120 |                           1146880 |                248 |   2.38 |   4.38 |
| 32768    | quality        |        0 |                                 0 |                242 |   2.17 |   2.67 |
| 32768    | speed          |      120 |                           1146880 |                245 |   2.17 |   3.00 |
| 32768    | cost_efficient |      120 |                           1146880 |                254 |   1.83 |   2.33 |

The switch totals describe potential history reprocessing, not measured token savings. Keep 16,384 as the provisional threshold. The smaller cutoff retained more models on this fixture, which cannot measure response quality.

### Live long input control

Each policy started with one Sonnet seed, then sent one identical 61,458-byte follow-up per arm through tool-free Claude CLI calls. The router selected the model from a Sonnet and Haiku catalog. Alternate policies ran the new arm first. Each arm made one root call per policy, zero helpers, and returned the correct integer from a synthetic module. Fresh counts include cache writes. Each pair is old / new.

| Policy         | Root switches | Fresh tokens  | Cache reads  | Output tokens | Wall time ms |
| -------------- | ------------- | ------------- | ------------ | ------------- | ------------ |
| Balanced       | 1 / 0         | 25691 / 23075 | 649 / 2441   | 122 / 3       | 2699 / 2017  |
| Quality        | 0 / 0         | 2 / 23075     | 25514 / 2441 | 3 / 3         | 2518 / 2250  |
| Speed          | 1 / 0         | 23096 / 23075 | 3244 / 2441  | 56 / 55       | 2225 / 2494  |
| Cost efficient | 1 / 0         | 23096 / 23075 | 3244 / 2441  | 63 / 3        | 2583 / 2123  |

These were repeated long prompts in fresh CLI sessions. They do not measure native session reuse. Quality selected Sonnet twice and the second call benefited from the identical prompt. This ordering effect prevents a claim of overall input savings. Do not expand the rollout on these results.

### Live reviewer calibration

The real isolated Claude runner received a synthetic SQLite cursor query and a version that repeats the cursor row. The harness checked the working directory, disabled tools, settings sources, strict MCP and session persistence flags on each call. The advisory control used the original lead guidance as a proxy, not a full delegated session. Haiku handled the judge and each critic separately. On the first managed pass two of three clean checks were inconclusive because suggestions appeared in the defect list. After clarifying what counts as blocking, all three clean checks were accepted and all three seeded defects were rejected. The validator still treats contradictory results as inconclusive. One Sonnet repair of a rejected draft passed six independent SQLite checks including an empty tail. No model edited the checkout.

| Policy and arm            | Starts | Defects found | False rejections | Inconclusive | Fresh input incl. writes | Cache reads | Output | p50 / p95 ms |
| ------------------------- | -----: | ------------: | ---------------: | -----------: | -----------------------: | ----------: | -----: | ------------ |
| Balanced control          |      2 |           1/1 |                0 |            1 |                     4513 |        5058 |   2511 | 7944 / 8363  |
| Balanced managed          |      2 |           1/1 |                0 |            0 |                     4586 |        5057 |   1158 | 7975 / 9996  |
| Balanced repair, separate |      1 |             — |                — |            0 |                     3838 |           0 |    192 | 2564 / 2564  |
| Quality control           |      4 |           2/2 |                0 |            1 |                     1867 |       17255 |   4635 | 7237 / 7391  |
| Quality managed           |      4 |           2/2 |                0 |            0 |                     3882 |       15392 |   3239 | 5944 / 11119 |

Counts aggregate two drafts. Speed and Cost efficient request no automatic review. The review experiment kept the author fixed and made no additional root calls. Small sample sizes, sequential calls and shared caches limit interpretation. The earlier MCP eval checked parallel same-revision submission. Neither experiment proves the generality of the score cutoff.

### Adapter evidence and recovery

The audit separates recovery eligibility from isolated review. Only Claude opts into the tool-free runner. The live calibration above exercised it with synthetic material. A recorded Claude 429 included a CLI-generated reply. Recovery can ignore that reply only in the refused turn with zero output, no reasoning and no local command. Missing usage prevents this exception. Claude 529 and Codex structured rejections have synthetic coverage only. Obtain recorded examples before expanding rollout. Cursor, Grok, Kiro, Muse, fx, Pi, Antigravity, OpenCode, ACP and Replay supply neither guarantee. MCP support varies by driver and mode and cannot establish isolation.

Tempo uses its context handoff for a replacement and declines when it cannot transfer the context. Tier and identity are the fallback where per-dimension and family data are absent. Guidance travels in user content. Prefix reuse across providers remains unknown. The startup path now claims a rejection missed before a crash. The recovery suite covered scheduler outcome reads, without exercising a real scheduled job against a refusing provider.

### Completion and review limits

A separate pass ran 146 tests across seven overlapping suites for review admission, recovery, completion delivery, child retry, read settlement and MCP. The server typecheck passed again after integration. The tests exercise stale writes, an obsolete caller, a changed draft, completion with an unfinished repair and a late result. A resumed lead can spend only the remaining original slot. Ordinary delegation and automatic review share capacity.

Follow-up integration tests verified that simultaneous critics can reserve distinct slots for the same draft under the real dispatch lock. Recovery refuses a replacement if a review has already consumed a start. A lead can yield in the same transaction that records the child, then receive a judge verdict on its original plan. An observer timeout leaves the reviewer running until the reservation deadline. The tests cover Stop and disposal while yielded, and show that a repair started by a resumed lead blocks an ordinary remote delegation at capacity.

The live Claude tests verified isolated review and a separate repair against SQLite. The orchestration tests used controlled provider responses. A single uninterrupted live provider run from rejection through root verification remains a rollout check.

All 272 tests passed across nine server suites, including the seven launch and MCP failures from the broader run. Replay had exposed its settings to services with their own branch prefixes and provider restrictions. The harness now exposes its test controls separately. Server and client-runtime typechecks, targeted lint and formatting passed.

The isolated tool returns findings to the requesting call. Only the bounded verdict and digests persist. A repeated call can recover status but cannot recover lost finding text. The tool does not create a separate background task or wake a lead solely to ask for a review. Verify an interrupted live provider session with mixed delegations before wider rollout.

On reconnect the shared summary now evaluates running slots against the environment clock without changing the snapshot or polling. All 16 client Auto tests passed. The final web, mobile, server and focused client Auto typechecks passed. The full client-runtime recheck also passed after two transient diagnostics in concurrent Scout work cleared.

## Rollout decision and outstanding verification

The original archive kept both switches off pending verification. The subsequent rollout decision below supersedes that default. The focused integration run passed 648 tests in 18 suites. The crash tests cover both sides of the dispatch fence, shared credentials, linked callers, reduced permissions, attachments, scheduled outcomes and queue order. A resumed lead uses the original plan and spent starts. Stale attempts cannot claim slots or change the draft.

### Follow-up rollout

The user requested both switches enabled. Fresh and upgraded configurations now default `autoMode.leadRecovery` and `autoMode.managedReview` to true. Explicit false values still disable each behavior independently. This does not switch manual threads or the default model to Auto. Isolated reviews can use connected provider quota. Only supported adapters qualify.

- **4.7 complete.** A combined test against the real orchestrator with scripted providers and a controlled clock reserved a judge, triggered child quota recovery, advanced beyond the deadline and ran the startup sweep. Duplicate observation, a late rejection and Stop competed for the parent lock. A repeated sweep left one charged, expired review, exactly two child starts, one completion record, no pending delivery and no second lead execution. The separate capacity, wait, yield, crash and duplicate delivery tests remain in place. All 285 tests in ten server suites passed.
- **5.3 partially verified.** In an isolated web session both switches appeared on with a pre-existing policy and no saved switch values. Disabling both persisted false values and re-enabling restored the defaults. Replay ran through an authenticated OpenSSH forward and through a relay restricted to this Mac's own network interface. Both routes handled steering and Stop. Excluding every provider blocked dispatch. Re-enabling Replay, selecting it manually and switching back to Auto completed the next turn. The stored runs showed five completions, two interruptions and one blocked attempt. Two steers stayed within their original turns.
- Web settings, composer, defaults and schedule tests passed. The mobile settings, scheduler and blocked-route suites passed 37 tests. Contracts, server, client runtime, web and mobile passed typechecking. Six SSH suite cases were skipped by the test runner. The local SSH and network checks used one Mac. There was no linked second machine or native Device tool. Verify the same flow on a separate LAN/SSH host and native iOS and Android clients before claiming full device coverage. Long resumed provider sessions and additional recorded rejection fixtures remain useful for evaluating quality and cost.
