# Codex platform architecture proposal

## Decision (locked)

**Deepen Tempo’s existing Codex App Server integration. Do not build a competing coding-agent
runtime, embed Codex Rust crates, or route all providers through Codex.**

Tempo already matches OpenAI’s recommended integration shape: a durable host that launches
`codex app-server`, speaks JSON-RPC, and renders thread/turn/item streams with approvals.

```
User / clients (web, desktop, mobile)
        │
        ▼
Tempo Orchestrator → EventSink → EffectWorker
        │
        ├─ Provider registry / AutoRouter / auth / usage
        ├─ Multi-agent: delegate_task, Auto team, remote peers
        ├─ Tempo MCP, worktrees, checkpoints, Git/PR, terminals
        │
        └─ ProviderAdapterV2
              ├─ Codex ──── codex app-server (JSON-RPC) ─── Codex core
              ├─ Claude ─── Agent SDK
              ├─ Cursor ─── Agent SDK
              ├─ OpenCode / ACP / …
              └─ …
```

## Critical questions (answers)

| Question                                      | Answer                                                                                                                |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Integrate App Server directly?                | **Yes — already done.** Expand coverage; keep Tempo projections as source of truth.                                   |
| Reuse Codex Rust crates?                      | **No.** Binary + protocol boundary is the stable contract.                                                            |
| Subprocess vs embedded?                       | **Subprocess** (`codex app-server`), existing/managed installs.                                                       |
| Native Tempo agent loop on our model APIs?    | **No** for v1+. Would duplicate sandbox/tools/approvals and fight BYO-subscription CLIs.                              |
| Reuse Codex TS SDK?                           | Prefer `effect-codex-app-server` (Effect-native, generated schemas).                                                  |
| Bridge to Tempo events?                       | Keep `CodexAdapterV2` → `ProviderAdapterV2Event` → ingestor. Extract modules; stop growing the 10k-line adapter file. |
| Other providers powering “Codex-like” coding? | Each provider keeps its own tool loop. Tempo adds shared MCP/orchestration/worktrees on top.                          |
| Model-specific tool calling?                  | Handled inside each provider harness, not Tempo.                                                                      |
| Consistent semantics across providers?        | Capability matrix + honest degradation (`03_providers.md`), not emulated modes.                                       |

## Ownership split

**Tempo owns:** provider instances, model routing/Auto, multi-agent coordination, usage overlays,
preferences, platform permissions UI, MCP control plane, worktrees, checkpoints, remote pairing,
projections/wire budgets.

**Codex owns (when selected):** agent loop, apply_patch/shell sandbox, native skills/hooks/apps,
Guardian, native review turns, Codex-home persistence for its threads.

**Never:** a second orchestration layer inside the Codex driver; Tempo-emulated “full access” that
the provider does not enforce; baking Codex Remote Control over Tempo’s remote model.

## Enhancement themes (not a rewrite)

1. **Surface unused App Server power** — `review/start`, Guardian loop, skills change notifications,
   typed background terminals, optional Apps.
2. **Honesty** — capabilities must match implemented host behavior (e.g. dynamic tool callbacks).
3. **Schema hygiene** — regenerate `effect-codex-app-server`; type methods already used via `raw.request`.
4. **Packaging** — migrate Codex driver toward `packages/provider-codex` when practical.
5. **Multi-agent coding** — use existing `delegate_task` / Auto / worktree isolation for
   architect/implement/test/review roles; do not spawn fixed agent farms by default.

## Trade-offs

| Approach                                | Pros                                                                                 | Cons                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| **A. Deepen App Server (chosen)**       | Aligns with upstream; reuses years of Codex sandbox/tools; fits multi-provider model | Bound to Codex binary quirks; OpenAI-specific features stay Codex-only       |
| B. Embed / vendor Codex core            | Closer control                                                                       | License/ops burden; breaks BYO CLI; fights updates                           |
| C. Tempo-native coding loop             | Provider-agnostic tools                                                              | Huge security/product surface; duplicates every provider Tempo already wraps |
| D. Codex as sole runtime for all models | One harness                                                                          | Codex is not a general multi-provider runtime; violates platform thesis      |

## Related docs

- [Repository audit](./CODEX_REPOSITORY_AUDIT.md)
- [Gap analysis](./CODEX_APPLICATION_GAP_ANALYSIS.md)
- [Implementation plan](./CODEX_IMPLEMENTATION_PLAN.md)
- [Providers](../03_providers.md), [Architecture](../01_architecture.md)
