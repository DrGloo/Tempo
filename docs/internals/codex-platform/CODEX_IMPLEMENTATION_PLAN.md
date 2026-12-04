# Codex platform implementation plan

Aligned with [architecture proposal](./CODEX_ARCHITECTURE_PROPOSAL.md). Phases are independently
verifiable. Do not open a competing agent runtime.

## Phase A — Investigation (done in this effort)

- [x] Codex App Server / harness audit
- [x] Tempo provider + orchestration audit
- [x] Capability matrix + architecture decision

## Phase B — Foundations

| Task                            | Touch points                                             | Acceptance                                         |
| ------------------------------- | -------------------------------------------------------- | -------------------------------------------------- |
| Document ownership in internals | `docs/internals/codex-platform/*`                        | Decision readable without reading 10k-line adapter |
| Schema sync plan                | `packages/effect-codex-app-server/scripts/generate.ts`   | Experimental methods Tempo uses listed for typing  |
| Capability honesty              | `CodexProviderCapabilitiesV2`                            | Declared caps match host behavior                  |
| Extract review helper module    | new `CodexReview.ts` (avoid growing `CodexAdapterV2.ts`) | Review RPC callable without new god-file growth    |

## Phase C — Native review (`review/start`) — **landed**

| Task                                  | Touch points                                                | Acceptance                                                       |
| ------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------- |
| `parseReviewCommand` + review targets | `orchestrationV2.ts`                                        | Slash parsing covers uncommitted / base / commit / custom        |
| Session API `startReview`             | `ProviderAdapter.ts`, `CodexAdapterV2` / `CodexReview.ts`   | Calls App Server `review/start` inline                           |
| Orchestration routing                 | `RunExecutionService`, session manager, turn-start delivery | `/review` mirrors `/compact` path                                |
| UX entry                              | Codex `REVIEW_SLASH_COMMAND`                                | Composer slash surfaces `/review`                                |
| Review mode items                     | entered/exitedReviewMode                                    | No-op for projection; findings stream as agent messages          |
| Tests                                 | contracts + server                                          | Parser, routing, unsupported path covered                        |
| Capability honesty                    | `CodexProviderCapabilitiesV2`                               | `supportsDynamicToolCallbacks: false` until host callbacks exist |

## Phase D — Guardian + skills refresh

- Guardian started / strict / warning / override path
- `skills/changed` → refresh provider skill catalog for cwd
- Prefer Tempo `disabledSkills` as SoT; optional Codex `skills/config/write` only if product needs Codex-home persistence

## Phase E — Apps / connectors (gated)

- Feature-flagged `app/list` + install state in settings
- Do not strip apps when user explicitly enables them

## Phase F — Packaging / hygiene

- Split hot paths out of `CodexAdapterV2.ts` (already >10k lines)
- Move toward `packages/provider-codex` per `03_providers.md`

## Phase G — Hardening

- Security cases for review + guardian overrides
- Perf: keep `turn/diff/updated` opt-out unless measured
- Regression: existing Codex turns, approvals, MCP, subagents, checkpoints

## Explicitly out of scope

- Tempo-native apply_patch/shell agent loop
- Codex Remote Control / realtime voice
- Copying Codex UI wholesale
- Fixed always-on architect/frontend/backend agent farms (use `delegate_task` when needed)

## Definition of done (platform)

Not “Codex clone.” Done means: App Server depth for high-value methods, honest capabilities, Tempo
orchestration still the control plane, tests for new paths, no regressions on other providers.
