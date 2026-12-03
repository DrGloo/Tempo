## Context

`VcsStatusBroadcaster` watches HEAD and index. Index churn during agent edits triggers full local status; subscribers with remote/Changes demand also run untracked review-index work and merge-base numstat (large budgets). Remote poll loops (default 30s fetch + PR lookup) multiply per cwd.

## Goals / Non-Goals

**Goals:**

- Agent file edits no longer synchronously force Changes-totals computation on every index event.
- Branch/HEAD UI still updates promptly on checkout/commit.
- Source Control panel can still show accurate totals when opened or after turns settle.

**Non-Goals:**

- Replacing git porcelain with a custom filesystem watcher inventory.
- Changing forge PR APIs.
- Removing automatic fetch entirely.

## Decisions

1. **Split “dirty working tree” from “expensive totals”.** Index events mark dirty and debounce a lightweight status refresh; totals require an explicit demand class (panel open, idle timer, turn-end).

2. **Debounce index-driven refreshes** (order of hundreds of ms to low seconds under burst) rather than ignoring index entirely—so SC file lists still move.

3. **Keep HEAD-driven reconcile** for branch switches; do not attach totals to HEAD-only updates unless demand says so.

4. **Coalesce remote fetch by `gitCommonDir`** where cheap; lengthen idle interval as a follow-up if metrics still show contention.

## Risks / Trade-offs

- **[Risk] SC totals briefly stale during a turn** → Mitigation: refresh on panel focus / turn end; show dirty indicator if needed.
- **[Risk] Missed external `git add` without index watch** → Mitigation: retain debounced index watch for lightweight status.
- **[Risk] Multi-worktree fetch storms remain** → Mitigation: common-dir coalesce; separate PR metadata poll later.

## Migration Plan

- Server-only behavior change; clients keep existing subscription shapes.
- Rollback by restoring previous watch→full refresh coupling.

## Open Questions

- Exact debounce durations and whether desktop vs headless server should differ.
- Whether turn-end should always compute totals or only when a client has SC subscribed.
