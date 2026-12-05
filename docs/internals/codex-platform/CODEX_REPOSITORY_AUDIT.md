# Codex repository audit

Upstream: [openai/codex](https://github.com/openai/codex) (Apache-2.0). Tempo pins App Server
schemas via [`packages/effect-codex-app-server`](../../../packages/effect-codex-app-server) (generator
ref in `scripts/generate.ts`).

## What Codex is

Codex is a local coding-agent harness. Surfaces (CLI TUI, IDE, desktop, web) share **Codex core**
(agent loop, tools, sandbox, persistence). Clients talk to that harness through **Codex App
Server**: bidirectional JSON-RPC (“JSON-RPC lite” over stdio JSONL).

OpenAI’s own integration guidance prefers App Server over MCP wrapping or reinventing the loop:
[Unlocking the Codex harness](https://openai.com/index/unlocking-the-codex-harness/).

## Architecture (upstream)

| Layer               | Role                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------- |
| Codex core          | Agent loop, tool execution, sandbox, thread persistence, config/auth                          |
| App Server          | Long-lived process: stdio reader → message processor → thread manager → core sessions         |
| Protocol primitives | **Thread** (durable) → **Turn** (one unit of work) → **Item** (typed started/delta/completed) |
| Bidirectional RPC   | Client requests; server notifications; server-initiated approvals/questions                   |

Other integration modes (narrower): `codex exec` (one-shot/CI), Codex SDK (TS library), `codex
mcp-server` (MCP tool surface).

## Capability areas investigated

**Runtime:** agent loop, multi-step tool use, context compaction, thread resume/fork/archive,
interrupt/steer, token usage, rollback/revert.

**Coding tools:** filesystem, apply_patch / fileChange, shell (+ background terminals), git-facing
workflows, web search, image gen/view, plan/todo items.

**Extensibility:** MCP servers/resources/OAuth, skills (+ config write / change notifications),
hooks, apps/connectors, plugins/marketplace (evolving), dynamic tools (`item/tool/call`).

**Security:** approvalPolicy + sandboxPolicy, permission profiles, Guardian auto-review, network
permissions, workspace roots.

**App Server extras:** `review/start` (native reviewer), realtime, remoteControl, memory mode,
process/\* (experimental), fuzzy search, account/login and rate limits.

## Licensing

Apache-2.0 with NOTICE. Prefer App Server protocol clients and Tempo-owned adapters over copying
Rust core. Preserve notices if vendoring generated schema or small protocol helpers. Do not copy
telemetry/feedback upload paths into Tempo (local-first).

## Tempo already uses this

Tempo launches `codex app-server`, speaks the generated protocol, and maps events into
orchestration-v2. See [architecture proposal](./CODEX_ARCHITECTURE_PROPOSAL.md). This audit does
not recommend embedding Codex core as a Rust crate or reimplementing the agent loop in Node.
