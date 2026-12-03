## Why

`Orchestrator.ts` (~18.5k lines) still owns decide logic for almost every command family inside one `makeOrchestrator` factory, despite many extracted services that mostly facade Orchestrator or run post-commit effects. `ProjectionStore.ts` (~10k) similarly mixes apply, reads, shell, search, and recovery. This cognitive load slows safe performance work and makes dual in-memory vs SQL apply paths easy to drift.

## What Changes

- Peel Orchestrator by command family into modules that export decide helpers + thin Effect handlers (message dispatch, thread mutation, queue, delegated completion, etc.), leaving Orchestrator as compose + `dispatchOnce`.
- Clarify the facade vs brain boundary: transports/MCP keep a facade; new decide logic must not grow inside wrappers that only re-export Orchestrator.
- Split ProjectionStore along existing seams (`ProjectionApply`, `ProjectionReads`, `ShellProjection`, `ProjectionRecovery`) with behavior-identical moves first.
- Document that projection reads during decide are expected; external FS/Git probes belong in effects—not expand decide I/O.
- Do **not** rewrite LiveStreamBudget, ThreadLiveEventCoalescer, CommandOutputHub, or wire body-omission machinery.

## Capabilities

### New Capabilities

- `orchestrator-module-boundaries`: Structural boundaries for orchestration decide modules and projection persist/query splits without changing command semantics.

### Modified Capabilities

- (none — behavioral requirements stay as today’s tests; this is module boundary + maintainability)

## Impact

- `apps/server/src/orchestration-v2/Orchestrator.ts` and sibling services
- `apps/server/src/orchestration-v2/ProjectionStore.ts`
- Orchestrator fixture/replay/integration tests; MCP/TMS call sites if read APIs move
- High merge risk; extract-with-same-tests first
