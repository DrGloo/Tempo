## Why

Client streaming reducers still do avoidable per-delta work: omitted-body restore uses `findLast` over message arrays; shell updates deep-equal entire `OrchestrationV2ThreadShell` structs (~80 fields); interrupt/revert/stop still RPC `getThreadProjection` even though send already avoids it; and presentation classification remains duplicated across web/mobile adapters on top of `client-runtime/work-log`.

## What Changes

- Id-index (or equivalent) lookups for streaming omitted-body restore instead of repeated linear scans.
- Narrow shell equality (or server “unchanged” markers) for hot shell deltas while keeping deep equality where snapshot merge needs it.
- Use local environment/thread cache for interrupt/revert/stop/worktree-prep lookups; fall back to RPC on miss; extend `commands.performance.test.ts` beyond send.
- Push shared work-log classification/summary helpers further into `client-runtime` where both surfaces already want the same rules (no forced UI unification).

## Capabilities

### New Capabilities

- `client-stream-reducer-cost`: Client-runtime requirements for cheap streaming projection updates, shell identity compare, and avoiding full-projection RPCs when local state is enough.

### Modified Capabilities

- (none)

## Impact

- `packages/client-runtime/src/state/orchestrationV2Projection.ts`
- `packages/client-runtime/src/state/shellReducer.ts`
- `packages/client-runtime/src/operations/commands.ts` (+ performance tests)
- `apps/server/src/orchestration-v2/ShellStream.ts` (if unchanged markers)
- `packages/client-runtime/src/work-log/*`
- Wire/transfer budgets must stay green (`vp run test:perf:v2-wire`)
