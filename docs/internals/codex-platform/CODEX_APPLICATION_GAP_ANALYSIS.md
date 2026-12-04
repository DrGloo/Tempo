# Codex ↔ Tempo capability matrix

Tempo is a multi-provider control plane. Coding tools run inside each provider’s native runtime.
Codex is already a first-class **App Server** driver, not a thin CLI wrapper.

Primary code: [`CodexAdapterV2.ts`](../../../apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts),
[`CodexProvider.ts`](../../../apps/server/src/provider/CodexProvider.ts),
[`effect-codex-app-server`](../../../packages/effect-codex-app-server).

## Classification key

1. Already implemented and reusable
2. Implemented but needs improvement
3. Missing and worth implementing
4. Partially reusable from Codex (protocol already typed)
5. Not relevant (Tempo owns a better equivalent, or product boundary)
6. Requires a different architectural approach

| Codex capability                      | Tempo today                                    | Class | Proposed direction                                        |
| ------------------------------------- | ---------------------------------------------- | ----- | --------------------------------------------------------- |
| Agent execution engine                | Codex App Server via adapter                   | 1     | Keep; do not fork a Tempo loop                            |
| Thread / turn / item lifecycle        | Orchestration-v2 + adapter mapping             | 1     | Keep EventSink/EffectWorker as SoT                        |
| Tool execution (shell/file/patch)     | Native Codex tools                             | 1     | Keep provider-native                                      |
| Terminal / background terminals       | Partial (`raw.request` list/terminate)         | 2     | Type + clean; interactive later                           |
| MCP                                   | Inject Tempo MCP + Codex MCP APIs              | 1     | Keep                                                      |
| Skills list / disable                 | Probe + Tempo `disabledSkills` → thread config | 2     | Optional `skills/config/write`; listen `skills/changed`   |
| Approvals / sandbox                   | RuntimeMode → approval/sandbox policies        | 1     | Keep honesty rules in `03_providers.md`                   |
| Guardian auto-review                  | Only completed denial rationale                | 3/4   | Handle started/strict/warning + override                  |
| Context compaction                    | `thread/compact/start` + items                 | 1     | Keep                                                      |
| Streaming events                      | Typed adapter events → projections             | 1     | Keep; measure before re-enabling turn diffs               |
| Git / diffs / checkpoints             | Tempo Git + hidden-ref checkpoints             | 1     | Keep Tempo ownership                                      |
| Sandboxing                            | Codex-native enforcement                       | 1     | Never fake modes in Tempo                                 |
| Native code review (`review/start`)   | Not wired                                      | 3/4   | First-class capability + UX                               |
| Apps / connectors                     | Typed, unused; stripped on some paths          | 3     | Settings/composer when stable                             |
| Plugins / marketplace                 | Typed; upstream unstable                       | 5/3   | Wait stability; read-only later                           |
| Multi-agent                           | Codex subagents + Tempo `delegate_task` / Auto | 1     | Prefer Tempo orchestration for cross-provider             |
| Provider / model routing              | Tempo AutoRouter + instance registry           | 1     | Tempo retains ownership                                   |
| Auth (ChatGPT)                        | Tempo managed OAuth + existing CLI home        | 1     | Keep Tempo-owned managed path                             |
| Session persistence / recovery        | Projections + RuntimeRecovery                  | 1     | Keep                                                      |
| Remote / pairing                      | Tempo remote + Tailscale share                 | 5     | Do not adopt Codex Remote Control                         |
| Realtime voice                        | Untyped/unused                                 | 5     | Out of scope                                              |
| Dynamic host tools (`item/tool/call`) | Capability claimed; host path incomplete       | 2     | Honest capability or implement                            |
| Schema freshness                      | Pinned generator + manual patches              | 2     | Regenerate; type experimental methods Tempo already calls |
| Package boundary                      | Codex still under `apps/server`                | 2     | Migrate toward `packages/provider-codex` over time        |

## Coverage snapshot (App Server)

- Typed client methods ≈ 108; Tempo actively calls ≈ 30
- Typed notifications ≈ 85; handled ≈ 22
- Experimental methods already used untyped: `thread/sample`, `thread/backgroundTerminals/*`

## OpenAI-specific assumptions (not provider-agnostic)

Managed token-sharing provider, ChatGPT OAuth, OpenAI rate-limit routes, service tiers, Cyber Access
options, `$skill` mention syntax, additionalContext size caps, managed multi-agent feature flags.
These belong in the Codex driver only.
