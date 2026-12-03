## Why

Mobile `ThreadFeed` virtualizes with LegendList, but `extraData={listAppearanceData}` rebuilds a large object every render and forces visible-row invalidation; `renderFeedEntry` is a ~770-line cell-path ladder that re-resolves presentation; and mobile’s timeline engine in `threadActivity.ts` duplicates web fold/live/compaction rules, so fixes drift. Nested work-log lists and disclosure motion add further cost beside Reanimated’s commit-pausing disable.

## What Changes

- Stabilize feed invalidation: shrink `extraData` to a stable signature; bake assistant-meta / unsettled bits into presentation rows where possible.
- Split `renderFeedEntry` into typed row components with presentation derived once (not again in `getItemType`).
- Extract or share pure timeline projection (folds, visibility, live row, compaction) with web where semantics match; keep mobile-only guest/pending/disclosure behavior at the edges.
- Revisit nested work-log `AnimatedLegendList` (`recycleItems={false}`) and animation budget near the feed without breaking keyboard avoidance.

## Capabilities

### New Capabilities

- `mobile-thread-feed-performance`: Requirements for mobile thread list invalidation, row presentation, and shared timeline projection boundaries with web.

### Modified Capabilities

- (none)

## Impact

- `apps/mobile/src/features/threads/ThreadFeed.tsx`
- `apps/mobile/src/lib/threadActivity.ts`
- `apps/mobile/src/features/threads/thread-work-log.tsx`
- Possibly `packages/client-runtime` for shared projection helpers
- Mobile verification via `test-tempo-mobile`; existing feed/activity tests
