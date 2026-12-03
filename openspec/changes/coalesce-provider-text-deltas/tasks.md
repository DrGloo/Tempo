## 1. Shared coalescer

- [ ] 1.1 Read `docs/internals/03_providers.md` and `16_performance-regressions.md` and the existing `ProviderTextDeltaCoalescer` behavior/tests
- [ ] 1.2 Move or reimplement the coalescer in `packages/provider-core` with the same ~50ms window and structural flush rules
- [ ] 1.3 Re-export or thin-wrap from `apps/server` so Claude/Codex keep working without behavior change
- [ ] 1.4 Unit tests: burst deltas bound emits; final text equals concatenation; flush before tool/turn boundaries

## 2. OpenCode

- [ ] 2.1 Wire OpenCode v1 adapter text/reasoning streaming through the shared coalescer
- [ ] 2.2 Wire OpenCode v2 adapter text/reasoning streaming through the shared coalescer
- [ ] 2.3 Adapter tests for coalesced emit counts and final text on both versions

## 3. Cursor

- [ ] 3.1 Wire Cursor `text-delta` / `thinking-delta` paths through the shared coalescer
- [ ] 3.2 Adapter tests for independent entity coalescing and flush on turn end

## 4. Verification

- [ ] 4.1 Run targeted adapter/unit tests for touched packages
- [ ] 4.2 Run `vp run check:changed` before handoff
- [ ] 4.3 Note any follow-up for ACP/Pi/Muse adoption (out of scope unless trivial)
