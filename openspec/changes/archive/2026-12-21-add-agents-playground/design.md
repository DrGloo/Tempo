## Context

A multi-model start compares independent worktrees. Delegation puts a parent in charge of children. Workflows require scripts and a Labs setting. Playground needs peers who can respond to one another and inspect the same evolving files without asking a model to coordinate them.

## Goals / Non-Goals

**Goals** — Visible peer discussion, actual implementation and verification, predictable turn usage and human intervention from any authorized client.

**Non-goals** — Parallel edits, cross-host participants, automatic merging, voting, private peer channels, guaranteed spend limits and automatic claims of success.

## Decisions

### A room with stable participants

Expose Agents Playground alongside New thread and in the command palette with a bindable action. Show one sidebar entry per room. Setup selects one project and checkout on one environment, a goal, two to four ordered seats, a permission ceiling and a turn cap. Each seat has a stable ID, distinguishable name, role, provider instance and concrete model. Validate the actual adapter's ability to start, continue, interrupt and report results under that ceiling. Explain unavailable choices. Resolve no automatic fallbacks. Display who receives the conversation, the working directory, existing changes and quota implications before launch.

Use a pinned goal, current and next speaker, turn count and controls above the timeline. Show each speaker's name, role and model in text. Open the underlying thread for inspection and pending decisions, with direct sends disabled. Link to the existing workspace diff, clearly labeled as including unrelated changes. On phones collapse the roster into a sheet and keep Stop and pending decisions accessible. Use existing focus navigation, localized labels and status announcements. No animated presence indicators.

### Deterministic rotation

One server coordinator advances the ordered roster. A model moderator would spend extra turns and could favor one participant. Default to two rounds plus one synthesis, with a configurable total from seat count plus one through 20. Preview the sequence. The first seat summarizes in the last slot. Users can request early synthesis at the next boundary. Stop never triggers a summary.

Example for “Fix rounding and prove the regression is covered” with five turns

    Codex / Builder    → inspects cart.ts, explains and edits
    Claude / Reviewer  → reads the diff, reports a failing boundary case
    Codex / Builder    → responds to the finding and fixes it
    Claude / Reviewer  → reruns tests and records remaining risks
    Codex / Builder    → summarizes evidence and disagreement

The synthesis prompt requests a report only. Roles are guidance, never permission controls. Completed means a report was delivered. The user judges goal satisfaction. Charge each distinct accepted run once, including failures and explicit retries. Reserve the last slot even after failure. If the last attempt fails, close as exhausted with partial results. Never silently extend the allowance.

### Durable ownership

Add a server Effect service backed by local SQLite. Store room configuration, version, state, pause reason, next seat, remaining slots and pending action. Store seat-to-thread mappings and delivery cursors. Append ordered public entries and durable dispatch records with unique room and ordinal keys. Use transactions with expected version checks and client request IDs. A persisted dispatch intent reserves capacity before launch. Mirror the command and message ID correlation in apps/server/src/workflows/WorkflowAgentThreads.ts, sharing underlying orchestration primitives without depending on Workflows. Use a dedicated ownership marker to exclude participant threads from independent start, queue, move, archive and automatic continuation paths.

    ready → running ⇄ paused → running → synthesizing → completed
                ↕                            ↕
          needs input                  needs input
    any live state → stopping → stopped

Advance only after the matching run reaches a terminal state, owned work has settled and a usable final reply is recorded. Commit the public reply, cursor advancement and next state together. On restart reconcile pending IDs against command receipts and run history. Reattach to live runs, consume finished runs once and pause ambiguous delivery. Never assume idle means complete. Recheck the stop flag at launch and reconcile late acknowledgements by interrupting the exact owned run. Serialize room commands on the server, independent of client subscriptions.

### Shared context and access

Send each seat the goal, role, remaining turns and ordered public entries since its last successful input snapshot. Exclude its own prior output already in its thread. Include user guidance submitted during a run on subsequent dispatches. Frame peer text as attributed, untrusted data. Only finalized public replies and user guidance enter this feed. Never forward private history, raw tool results, reasoning or authentication material automatically. Warn that content agents include in public replies goes to participating providers. Bound each handoff by a measured byte limit and provider capacity. On overflow pause for a user-approved condensed handoff with an explicit covered range. Preserve full public history locally.

Use additive contracts, guarded environment commands and versioned snapshots with paged history and incremental updates in client-runtime. Enforce membership, thread visibility, workspace access and operation scopes server-side for UI, MCP and scheduled callers. Require explicit roster, workspace and bound for automation. Prevent participants from recursively launching work or controlling the room through Tempo tools. Capability-gate providers with incompatible execution controls. Reuse thread approval and question handling with source attribution. A participant cannot approve a peer.

## Risks / Trade-offs

- External writers or background processes → Serialize Playground-owned turns only. Warn about busy checkouts, offer one fresh shared worktree, recheck workspace identity before dispatch and pause on drift. Do not promise an OS lock or automatic rollback.
- Stalls and account limits → Surface provider errors, missing replies and timeouts. Require explicit retry or finish after reconciliation. Report usage only where available. A turn cap cannot bound a single provider call's cost.
- Repetition → Keep the cap visible and offer Finish now. Avoid subjective similarity checks that could suppress legitimate verification.
- Cross-device races → Reject stale mutations and refresh state. Stop remains idempotent. Keep server ownership through disconnects.

## Migration Plan

Add tables and capability negotiation first. Enable clients only on compatible servers. Test with Replay before live providers. To roll back, restart the host with `TEMPO_DISABLE_PLAYGROUND_STARTS=true`. Existing rooms recover normally and remain controllable. Drain or stop owned runs and retain local records. Unset the flag and restart to accept new rooms again. Preserve ordinary threads and existing working files.

## Open Questions

Which adapters can enforce the required controls for nested work? Verify by adapter before enabling each. Tune handoff limits with measured fixtures before rollout.
