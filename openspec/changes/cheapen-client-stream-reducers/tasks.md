## 1. Body restore index

- [ ] 1.1 Add id→message (and related) indexes or reuse WeakMap replacement hints for restore
- [ ] 1.2 Update `applyOrchestrationV2ProjectionEvent` restore path to use them
- [ ] 1.3 Tests: streaming restore correctness + no full-list scan requirement

## 2. Cheap shell equality

- [ ] 2.1 Define hot-field shell equality for stream reuse
- [ ] 2.2 Apply on client `shellReducer`; mirror server skip if appropriate
- [ ] 2.3 Tests for reuse vs real status/title/pending changes

## 3. Local-cache command paths

- [ ] 3.1 Teach interrupt/revert/stop helpers to read warm local projection first
- [ ] 3.2 RPC fallback on cache miss
- [ ] 3.3 Extend `commands.performance.test.ts` for at least one warm-cache path

## 4. Work-log consolidation (bounded)

- [ ] 4.1 Move one duplicated classification/summary helper into `client-runtime/work-log`
- [ ] 4.2 Point web and mobile call sites at it with existing tests green

## 5. Verification

- [ ] 5.1 `vp run test:perf:v2-wire` (or targeted transfer budget tests) if wire-adjacent
- [ ] 5.2 `vp run check:changed`
