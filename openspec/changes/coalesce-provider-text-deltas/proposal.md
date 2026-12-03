## Why

OpenCode and Cursor adapters emit a full `message.updated` / `turn-item.updated` (and often `node.updated`) on every text or reasoning delta, while Claude and Codex already coalesce through `ProviderTextDeltaCoalescer` (~50ms). High-frequency deltas flood the event store and live streams, stalling other threads—the exact failure mode `docs/internals/16_performance-regressions.md` warns about.

## What Changes

- Lift text-delta coalescing into `packages/provider-core` (or equivalent shared adapter helper) so package adapters can use it without importing `apps/server`.
- Wire OpenCode v1 and v2 adapters and the Cursor adapter to coalesce streaming assistant/reasoning text the same way Claude/Codex do.
- Preserve first-token latency and final-answer semantics (flush on turn boundaries, tool starts, and idle timeout).
- Add/extend adapter tests that prove burst deltas collapse to a bounded emit rate without dropping the final text.

## Capabilities

### New Capabilities

- `provider-text-delta-coalescing`: Shared, behavior-preserving coalescing of streaming assistant and reasoning text deltas at the provider adapter boundary before orchestration ingestion.

### Modified Capabilities

- (none — no existing OpenSpec capability covers adapter streaming emit rates)

## Impact

- `apps/server/src/orchestration-v2/Adapters/ProviderTextDeltaCoalescer.ts` (source of current behavior)
- `packages/provider-core` (new shared helper)
- `packages/provider-opencode` v1 + v2 adapters
- `packages/provider-cursor` adapter
- Live stream / EventSink load under streaming turns; `vp run test:perf:v2-wire` and adapter unit tests
