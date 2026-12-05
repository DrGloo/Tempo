# Codex platform testing strategy

Follow [15_testing.md](../15_testing.md). Prefer Effect tests and provider replay harnesses over
sleeps/polling.

## Unit

- Review param mapping (uncommitted / baseBranch / commit / custom)
- RuntimeMode → Codex approval/sandbox (existing)
- Guardian notification → runtime request mapping
- Capability flags default false for non-Codex drivers
- Skill catalog refresh on `skills/changed`

## Integration

- Mock App Server peer: `review/start` → turn/items → `turn/completed`
- enteredReviewMode / exitedReviewMode item projection
- Approval + interrupt during review
- Existing Codex turn/steer/MCP/subagent suites remain green

## End-to-end / scenarios

When UI ships: start review from thread action, stream findings, interrupt, resume thread. Use
`vp run scenarios:prove` / test-tempo-app for user-visible paths. Prefer Replay (dev) provider for
non-Codex UI; real Codex only when the path is App Server–specific.

## Security

Cases listed in [CODEX_SECURITY_REVIEW.md](./CODEX_SECURITY_REVIEW.md).

## Regression

- Other providers’ adapters unaffected
- Auto routing / delegate_task / checkpoints / worktrees
- `vp run check:changed` on touched packages before push
