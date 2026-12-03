## Context

Architecture docs say Orchestrator decides events without I/O; practice includes projection reads (expected) and occasional FS probes (not). Many services exist (`RunExecutionService`, `ProviderTurnStartService`, `ThreadManagementService`) but decide logic and a huge `dispatchOnce` switch still live in `makeOrchestrator`. ProjectionStore owns apply + reads + shell + recovery in one Layer.

## Goals / Non-Goals

**Goals:**

- Move decide logic by command family into modules with the same tests passing.
- Split ProjectionStore files along apply/reads/shell/recovery without semantic drift.
- Make facades (TMS/MCP) stop being mistaken for the decide brain.
- Document decide vs effect I/O boundaries.

**Non-Goals:**

- Behavior changes to command semantics, wire budgets, or coalescing.
- Rewriting dual apply as a code generator in the first pass (shared event→patch can be a later task).
- Shrinking provider adapters.

## Decisions

1. **Extract by command family** (`messageDispatch`, `threadMutation`, `queue`, `delegatedCompletion`, …) exporting pure/decide helpers + thin `Effect.fn` handlers. Orchestrator composes and switches.

2. **Behavior-identical file moves first** for ProjectionStore; shared event→patch model is optional phase 2.

3. **Read pass-through APIs may move to ProjectionQueries** later; not required to start peeling dispatch.

4. **FS isolation probes for checkpoint rollback** move toward effects/pre-validation in a dedicated task—do not expand decide I/O while peeling.

## Risks / Trade-offs

- **[Risk] Ordering/idempotency regressions** → Mitigation: move one family at a time; orchestrator fixture/replay tests per family.
- **[Risk] In-memory vs SQL apply drift while splitting** → Mitigation: shared tests that apply the same event lists to both paths.
- **[Risk] Large merge conflicts** → Mitigation: mechanical moves, minimal renames, short-lived branches.

## Migration Plan

- Land extracts behind existing tests; no user migration.
- Rollback = revert commits per family.

## Open Questions

- First family to peel (likely `message.dispatch` vs queue)—Fable/reviewer preference.
- Whether TMS should shrink in the same change or only stop growing.
