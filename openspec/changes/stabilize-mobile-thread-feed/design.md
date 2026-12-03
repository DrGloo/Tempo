## Context

Mobile uses LegendList with a large `extraData` bag and a monolithic `renderFeedEntry`. Presentation lives in `threadActivity.ts`, parallel to web’s `MessagesTimeline.logic.ts`. Reanimated commit pausing is disabled for keyboard avoidance; nested work-log lists disable recycling.

## Goals / Non-Goals

**Goals:**

- Stable list invalidation so typing/expanding one disclosure does not refresh every visible row via new `extraData` identity.
- Cheaper cell path: presentation once, typed row components.
- Shared pure projection for folds/live/compaction where web and mobile already agree.

**Non-Goals:**

- Porting web minimap/attempt-fold/rollback UI to mobile.
- Merging composer draft stores wholesale (domain share only if needed later).
- Re-enabling Reanimated commit pausing (documented keyboard constraint).

## Decisions

1. **`extraData` becomes a revision signature** (counter or hashed bits). Volatile UI state moves into row data or narrow subscriptions.

2. **Bake `showAssistantMeta` / unsettled turn markers into presentation rows** like web, instead of rescanning in render + stuffing into `extraData`.

3. **Extract shared timeline projection into `client-runtime`** for overlapping rules; keep disclosure FLIP, guest/pending rows, and keyboard list shell on mobile.

4. **Nested work-log list**: prefer flattening or capped recycling in a follow-up task after outer feed stabilizes.

## Risks / Trade-offs

- **[Risk] Under-invalidation leaves stale footers** → Mitigation: include unsettled/meta in row identity; regression tests.
- **[Risk] Shared projection changes web behavior** → Mitigation: web goldens first; share only proven-identical rules.
- **[Risk] Disclosure motion breaks** → Mitigation: extract feed shell without rewriting FLIP in the same step.

## Migration Plan

- Stabilize invalidation + row split first; shared projection second; nested list last.
- Verify with `test-tempo-mobile`.

## Open Questions

- How much of `deriveMessagesTimelineRows` is safely shareable vs mobile’s restart-prefix cache model.
- Whether flattening nested work logs is acceptable UX on iOS.
