# Codex platform implementation log

## 2026-03-04 — Phase A complete; architecture locked

**Finding:** Tempo already integrates Codex via App Server (`codex app-server` +
`effect-codex-app-server` + `CodexAdapterV2`). Building a parallel Tempo coding-agent loop would
violate reuse and local-first multi-provider ownership.

**Decision:** Deepen App Server coverage; Tempo retains orchestration, routing, MCP, worktrees,
checkpoints.

**Artifacts:** this directory’s audit, gap matrix, architecture proposal, plan, security, testing
docs.

## 2026-03-04 — Phase C: native `/review`

- `parseReviewCommand` in contracts; Tempo slash `REVIEW_SLASH_COMMAND` on Codex.
- `ProviderAdapterV2SessionRuntime.startReview` + `ProviderReviewUnsupportedError`.
- `CodexReview.ts` maps targets; `CodexAdapterV2.startReview` calls App Server `review/start`
  (inline delivery).
- `RunExecutionService` / session manager / turn-start delivery route `/review` like `/compact`.
- Capability honesty: Codex `supportsDynamicToolCallbacks` set to false until host callbacks exist.

**Next:** Guardian loop, `skills/changed` refresh, schema typing for experimental methods.
