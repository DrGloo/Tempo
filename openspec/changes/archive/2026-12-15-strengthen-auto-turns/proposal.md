## Why

A long coding session mixes routine follow-ups with occasional difficult decisions. Tempo can change the lead on each turn, yet its provider preference misses the cost of rebuilding a long conversation and its review plan cannot distinguish a second opinion from a stronger model repairing the draft.

## What Changes

- Choose a root, workflow and supported effort per role using local demand for reasoning, code generation, debugging and tool use. Reassess at each new Auto turn and eligible Auto delegation.
- Keep one model responsible for the conversation by default. Account for history size, cache evidence and stable prompt prefixes before switching. Retain the four existing policy choices.
- Recover once from a confirmed failed lead start on another eligible provider instance. Stop on ambiguous execution, partial work or cancellation.
- Choose feasible reviewers together. Give each a focused brief and an enforceable read-only boundary. Limit automatic helpers to two starts per user turn, including replacements and work resumed after a delegated completion.
- Use Single for routine work. In Cascade, judge an efficient draft and request a stronger proposed repair only below the quality threshold. In Critique, run distinct checks in parallel and let the root revise.
- Show what ran, what was skipped and why. Keep manual selection, explicit delegation and user opt-outs intact.
- Compare outcomes against current Auto on local fixtures before enabling the change broadly.

## Capabilities

### New Capabilities

- `auto-turn-planning` covers capability matching, effort, workflow choice and cache-aware ownership.
- `auto-turn-resilience` covers safe dispatch, safe recovery and visible routing outcomes.
- `auto-review-execution` covers review eligibility, bounded dispatch, evidence and settlement.

### Modified Capabilities

None in the published specs. The earlier `add-auto-mode` change remains open. Reconcile its fixed-lead language with shipped per-turn routing before archiving it.

## Impact

- Shared routing, contracts, server orchestration, adapter capabilities, MCP delegation, durable run state and model-facing evals.
- Shared client state, web and desktop composer and Agents views, both mobile clients, translations and the Auto user guide. Existing entry points share server behavior.
- Keep routing records local. A helper receives a bounded excerpt on an eligible connected provider within the same Tempo environment. No external routing service, telemetry, new subscription, background model probes or automatic cross-machine dispatch. Optional reviews consume connected account usage.
