## Context

Chat wire budgets are healthy, but preview snapshots, storage cleanup, terminal fan-out, and MCP eager listing can still stall agents or startup. These are independent subsystems sharing “background work should not block the foreground” as the theme.

## Goals / Non-Goals

**Goals:**

- Coalesce/single-flight preview captures so overlapping observers do not multiply CDP/PNG/aria work.
- Keep workspace leases off full worktree byte walks; bound cleanup concurrency.
- Key terminal event delivery per session.
- Deferred/slim MCP defaults for tool list and PR reads.

**Non-Goals:**

- Redesigning the preview product UX.
- Removing storage cleanup.
- Changing PTY framing protocol.
- Removing MCP tools (defer/slim defaults only).

## Decisions

1. **Preview: single-flight per page** — overlapping snapshot requests share in-flight work or queue; agent polls may use lighter capture modes when full PNG+aria is unnecessary.

2. **Cleanup: measure without lease; lease only around remove** — cap walk concurrency; avoid double full walks.

3. **Terminal: keyed listeners** — publish to session subscribers only; keep sanitization fast-path.

4. **MCP: deferred listing default for provider sessions** where capability allows; `pull_request_read` activity/diff opt-in via `include`.

## Risks / Trade-offs

- **[Risk] Stale preview for agents** → Mitigation: coalesce returns latest; document max wait.
- **[Risk] Wrong orphan keep/remove** → Mitigation: shallow eligibility checks must still see marker files; tests on fixtures.
- **[Risk] Agents that never call tool_search** → Mitigation: docs + keep explicit full list path; evaluate gradually.

## Migration Plan

- Land subsystem by subsystem; feature flags only if MCP deferred listing needs escape hatch.
- Rollback per subsystem commit.

## Open Questions

- Whether deferred MCP listing becomes the default for all provider sessions or only new ones.
- Desktop recording unthrottle interaction with snapshot single-flight.
