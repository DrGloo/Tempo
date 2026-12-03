## Context

Wire path already blanks/omits bodies and coalesces live events. Client restore and shell equality still pay linear scans and deep schema equality per delta. Send path already avoids full `getThreadProjection`; interrupt/revert/stop do not. Work-log presentation is partially shared.

## Goals / Non-Goals

**Goals:**

- O(1) or amortized lookups for omitted-body restore on streaming updates.
- Cheap shell “same?” checks on hot deltas.
- Local-cache-first command helpers for interrupt/revert/stop with perf tests.
- Push duplicated classification into `client-runtime/work-log` where both surfaces agree.

**Non-Goals:**

- Changing transfer budget semantics or removing dual message/turn-item live families in one jump (may note as follow-up).
- Storing only one of `turnItems`/`visibleTurnItems` (high call-site risk).
- Rewriting JSON.stringify live-stream sizing in the same change unless trivial.

## Decisions

1. **Maintain id→entity indexes beside the projection** (or WeakMap replacement hints like turn items) for messages used in restore.

2. **Field-picked shell equality** for stream updates; keep `Schema.toEquivalence` for HTTP snapshot merge if needed.

3. **Extend `commands.performance.test.ts`** to cover interrupt/revert/stop not pulling full projection when cache warm.

4. **Shared work-log helpers first for classification/summary only**—UI chrome stays per surface.

## Risks / Trade-offs

- **[Risk] False shell equality drops sidebar updates** → Mitigation: include status/activity/pending/title/updatedAt/identity; tests for each field class.
- **[Risk] Stale local cache for stop/interrupt** → Mitigation: fall back to RPC on miss; never invent projection.
- **[Risk] Presentation wording drift while consolidating** → Mitigation: move with paired web/mobile tests.

## Migration Plan

- Library changes; clients pick up via workspace packages.
- Keep `vp run test:perf:v2-wire` green.

## Open Questions

- Whether server should emit an `unchanged` shell marker instead of client-side deep compare.
- Scope of work-log consolidation vs leaving it to the mobile/web changes.
