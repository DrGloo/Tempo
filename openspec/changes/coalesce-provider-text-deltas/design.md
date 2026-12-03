## Context

Claude and Codex already coalesce streaming text through `ProviderTextDeltaCoalescer` in `apps/server`. ACP/Pi/Muse have package-local flush equivalents. OpenCode (v1+v2) and Cursor emit on every delta into EventSink → projection apply → live stream. Package adapters cannot import the server coalescer today.

## Goals / Non-Goals

**Goals:**

- One shared coalescer API usable from `provider-*` packages and in-tree adapters.
- OpenCode and Cursor match Claude/Codex emit bounding for assistant and reasoning text.
- Final streamed text equals the uncoalesced concatenation; first visible token stays within the coalesce window.

**Non-Goals:**

- Changing wire schemas or omitting more turn-item fields.
- Coalescing tool-progress / command-output (already on separate paths / CommandOutputHub).
- Merging OpenCode v1 and v2 protocols.
- Moving Claude/Codex out of `apps/server` in this change.

## Decisions

1. **Put the coalescer in `packages/provider-core`.**  
   Alternative: duplicate in each package — rejected (four implementations already). Alternative: keep in apps/server and re-export — rejected (package adapters must not depend on apps/server).

2. **Default window ~50ms, flush on structural boundaries** (tool start, turn end, permission, idle). Match existing Claude/Codex behavior rather than inventing a new policy.

3. **Adopt in OpenCode + Cursor first; leave ACP/Pi/Muse alone** unless adoption is trivial. Their local flush already bounds emits.

4. **Prove with unit tests that burst N deltas → ≤ ~1 emit per window + final flush**, and golden final text.

## Risks / Trade-offs

- **[Risk] First-token latency feels slower** → Mitigation: keep ≤50ms window; flush immediately on first delta if product requires (measure before changing).
- **[Risk] Mid-burst tool call loses trailing text** → Mitigation: flush coalescer before emitting tool/permission events.
- **[Risk] Behavior drift vs Claude coalescer** → Mitigation: move existing implementation with tests; adapters call the same helper.

## Migration Plan

- Land helper + tests; switch OpenCode/Cursor behind existing adapter tests; no user settings or data migration.
- Rollback: revert adapter wiring; helper can remain unused.

## Open Questions

- Should `node.updated` companions to text deltas be coalesced/suppressed the same way, or only message/turn-item text?
- Exact package export path (`provider-core/server` vs subpath) to match existing package conventions.
