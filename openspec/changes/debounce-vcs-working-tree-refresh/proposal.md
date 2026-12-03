## Why

Detailed VCS subscribers watch `.git` for `HEAD` **or `index`**. Index rewrites during agent edits trigger `reconcileCheckedOutRef` → full local status, and remote-status subscribers also pull Changes totals (untracked intent-to-add + `diff-index --numstat` against merge-base, with multi‑MB budgets). That turns ordinary agent file writes into repeated expensive git work and UI stalls.

## What Changes

- Treat index/working-tree events as “dirty” signals: debounce heavily and refresh lightweight porcelain/file list without Changes totals by default.
- Schedule branch/Changes totals on idle, explicit Source Control open, or turn end—not on every index tick.
- Optionally separate HEAD (branch) watches from working-tree dirty polling so branch UI stays correct without paying totals on every edit.
- Keep failure backoff for blown untracked totals; avoid paying the full attempt on every index event before backoff can help.

## Capabilities

### New Capabilities

- `vcs-working-tree-refresh`: Rules for when Tempo refreshes local git status vs branch/Changes totals in response to filesystem watches and client subscriptions.

### Modified Capabilities

- (none)

## Impact

- `apps/server/src/vcs/GitVcsDriverCore.ts`, `GitVcsDriver.ts`
- `apps/server/src/git/GitManager.ts` and VCS status broadcaster / remote refresh loop
- Web/desktop/mobile Source Control freshness and PR/behind badges
- Agent turns that edit many files (primary user-visible stall path)
