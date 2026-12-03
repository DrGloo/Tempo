## Why

Several background paths can stall the server or agents even when chat wire budgets are healthy: overlapping preview automation snapshots (CDP + PNG + aria), storage cleanup measuring worktrees under workspace leases that provider startup waits on, terminal output fanning out through a global listener set with per-chunk sanitization, and MCP listing ~94 tools with eager PR detail/activity reads.

## What Changes

- Single-flight / coalesce preview observer snapshots; prefer lighter captures for agent polls where acceptable.
- Cap storage-cleanup walk concurrency; avoid holding workspace leases across full tree measures; skip double walks where only eligibility matters.
- Route terminal events per session (or keyed PubSub) instead of global fan-out; keep plain-text sanitization fast-path.
- Prefer deferred MCP tool listing for provider sessions; make PR activity/diff inclusion explicit; avoid eager forge round-trips on default reads.

## Capabilities

### New Capabilities

- `server-background-stall-bounds`: Bounds and coalescing rules for preview snapshots, storage cleanup leases, terminal event fan-out, and MCP eager work.

### Modified Capabilities

- (none)

## Impact

- `apps/server/src/preview/ServerBrowser.ts`, `apps/desktop/src/preview/Manager.ts`
- `apps/server/src/storageCleanup.ts`
- `apps/server/src/terminal/Manager.ts`
- `apps/server/src/mcp/OrchestratorMcpService.ts` and MCP toolkits / HTTP listing
- Agent `preview_*` latency, thread start under orphaned worktrees, terminal attach, MCP context size
