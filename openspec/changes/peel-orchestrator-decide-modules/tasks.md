## 1. Guardrails

- [ ] 1.1 Read `docs/internals/01_architecture.md`, `02_effect-services.md`, `16_performance-regressions.md`
- [ ] 1.2 Inventory `dispatchOnce` command cases into family buckets
- [ ] 1.3 Confirm budget/coalesce/wire modules are out of scope (no edits unless forced)

## 2. First decide-family peel

- [ ] 2.1 Extract one command family (recommend queue or message dispatch) into its own module with thin Effect handlers
- [ ] 2.2 Wire Orchestrator composition; delete inlined body
- [ ] 2.3 Run that family’s orchestrator fixture/replay tests

## 3. Additional families

- [ ] 3.1 Peel thread mutation decide helpers
- [ ] 3.2 Peel delegated completion / related wake decide helpers
- [ ] 3.3 Keep TMS/MCP as facades; add lint or review note against new decide logic there

## 4. ProjectionStore split

- [ ] 4.1 File-split apply vs reads vs shell vs recovery with behavior-identical moves
- [ ] 4.2 Shared tests applying the same events to in-memory and SQL paths
- [ ] 4.3 Optional follow-up task note for unified event→patch model (not required to close)

## 5. Verification

- [ ] 5.1 Broad orchestration-v2 tests for touched families
- [ ] 5.2 `vp run check:changed`
