# Providers

Provider protocols, account ownership, permissions, and capabilities belong at the
[adapter boundary](../../packages/provider-core/src/server/ProviderAdapter.ts). Orchestration and
clients read declared capabilities, never provider names.

## Identity and integration shape

- **App IDs are primary; provider IDs are refs.** Never match native provider IDs globally without
  provider/session/thread scope, and never let child provider turn completions close a parent run.
- **Route by provider instance, not driver kind.** Session state, catalogs, and credentials belong
  to a provider instance so two accounts on the same driver cannot share mutable state. Strip
  ambient credentials the instance did not configure.
- **Strict ACP compliance for non-first-party agents.** Generic
  [ACP Registry](../user/providers-acp.md) and local ACP commands follow the ACP specification
  strictly—never deviate from the spec or add agent-id checks, vendor extensions, or
  driver-specific workarounds in the shared ACP adapter for non-first-party agents. If an upstream
  ACP agent deviates from or lacks part of the spec, let orchestration degrade through capabilities
  rather than special-casing it here. Dedicated ACP flavors (over `packages/provider-acp`) are
  reserved for first-party drivers that need behavior outside the ACP spec; native
  `ProviderAdapter` adapters are only for non-ACP protocols.
- **Package boundaries.** Providers live in `packages/provider-<name>` (see
  [Pi](../../packages/provider-pi) as reference). Server code imports only
  `@drgloo/provider-core/server/*`, contracts, and shared, reaching host capabilities through
  `ProviderHost` rather than `apps/server`. Client definitions (`./client`) must stay browser- and
  React Native-safe.

## Choose the integration shape

The generic ACP integration excludes per-agent branches, private vendor RPC or HTTP calls, and
readers for a vendor CLI's credentials or history. A dedicated driver requires a maintainer's
explicit decision to own that integration. Existing exceptions establish no precedent.

Decline workarounds for agents that violate the ACP spec and ask the author to file an issue with
the agent's maintainer, including a minimal protocol transcript and the relevant spec section.
Missing portable capabilities belong upstream in ACP. Vendor-neutral primitives, including shared
ACP text generation and user-hosted HTTP quota sources, are welcome.

A misleading permission guarantee in Tempo is a Tempo bug. Correct the shared behavior so the capability
and permission claims match what the protocol can enforce.

## Honest capabilities and permissions

- **Declare only what the provider actually supports.** Turn off fork, rollback, steering, or
  subagent capabilities the provider lacks so orchestration degrades cleanly (for example, portable
  context handoff for forks). A capability left enabled that fails at runtime is a bug.
- **Never emulate missing permission modes.** Expose only modes the provider enforces natively; do
  not fake a mode by auto-answering approvals in Tempo. Unoffered stored modes fall back to Supervised.
  Pass native approval and question option IDs through unchanged, and ensure every request can be
  declined.
- **Hide plan mode unless it produces proposed-plan cards.**
- **Startup phases come from real signals.** An adapter reports the step a starting turn is on as
  `startupPhase` on its provider session, and only when the protocol says so: a notification or an
  awaited request with one meaning, never a timer. Clear it the moment the provider can be doing
  something else. Clients show it until the run's first output. A session that serves several
  threads names the one it describes with `startupPhaseThreadId`.
  Before a turn opens, even before the server has the send, clients show "Starting" only when the
  session is not live or reports a phase. A live session with no process reports `launch` while no
  turn is open; an open turn, even one being stopped, would read it as starting.
  Nothing an adapter emits during `openSession` is visible, because the session is not attached yet.
  Turn start republishes `runtime.providerSession`, so a phase that spans it must be on that record.
- **Reject conversation rollback before touching files** when the provider cannot roll back its
  conversation (see [checkpoints](./01_architecture.md#turn-completion-and-checkpoints)).

## Process, setup, and security boundaries

- **Health checks must stay passive.** Background status and model probes must never open a session
  that starts MCP servers, runs hooks, or launches a login flow. Reserve heavier probes for explicit
  refresh or setup.
- **A shared agent process carries nothing of one thread.** Threads of one Antigravity instance use
  one `agy` through [`SharedAcpProcess`](../../packages/provider-acp/src/server/SharedAcpProcess.ts),
  which gives each thread's runtime a connection that looks like a private child. Anything only one
  thread may see, such as its MCP credential, stays out of the process environment and reaches the
  commands of that thread's session instead. Share only an agent proven to keep the sessions of one
  process apart: MCP headers, working directory, cancel, and `session/close` ending the session's
  background work. `agy` keeps the MCP commands it starts until it exits, so a thread that needs one
  gets its own process.
- **Updates run only through a provably owning installer.** Prove ownership from the resolved
  executable path (or use a self-updater that checks its own install); leave ambiguous, pinned, or
  read-only installs (such as Nix) manual-only.
- **Attachments stay outside the project workspace.** Never copy uploads into the project tree to
  bypass a provider's sandbox or approval rules.
- **Tempo MCP tools.** Inject the thread's authenticated MCP server so agents can reach Tempo tools, and
  keep turns working if that server is unreachable.

## Model manifest

The bundled [`model-manifest.json`](../../apps/server/src/provider/model-manifest.json) is the only
source of model metadata: this build fetches no manifest updates, so model changes ship with a
release. Declare broken-version minimums in the manifest policy rather than as driver constants. Test
catalog and adapter semantics with synthetic model names so adding a model never requires duplicating
config in tests.

A model's `tier` (`frontier`, `standard`, `fast`) comes only from the manifest. Never infer it from a
model's name; a model without a manifest tier is unknown, and Auto treats it that way. The one
exception is OpenCode, which reports no tiers: a model whose id (after the last `/`) is exactly a
rated manifest slug or alias inherits that tier ([`inheritedModelTiers.ts`](../../apps/server/src/provider/inheritedModelTiers.ts)),
applied where the registry classifies snapshots. Never widen it to prefix or family matching.

## Auto routing

Auto is a flag (`modelRouting`) stored beside a concrete `modelSelection`, never a sentinel model.
Every consumer of `modelSelection` (adapters, the picker, usage, limit recovery, sticky picks) keeps
working unchanged, and no adapter can receive "auto" as a model id, the trap the `"Default"`
sentinel already taught. Leaving Auto only clears the flag.

An upstream sync once left the router intact but removed Auto from chat. The capability and
routing fields are optional for compatibility, so losing them still compiles. When merging upstream,
keep `ServerConfig.autoMode` in the host snapshot and pass the Auto choice through the composer.
A new thread carries `modelRouting` on launch. An existing thread sends `thread.model-routing.set`
and its live provider session must reflect the change on the next turn. A missing flag silently
falls back to manual selection, so a passing router unit test alone cannot verify these paths.

The router ([`autoRouting.ts`](../../packages/shared/src/autoRouting.ts)) is a pure function of
provider snapshots, settings and the request, so web and mobile can preview with the same code the
server runs at dispatch. The server's result is authoritative. Server-only inputs (workspace models,
registered adapters, the stale threshold, the re-probe) are supplied by the `AutoRouter` service;
call it rather than building router input by hand.

After hard eligibility and scarcity checks, Auto compares requested skills only when at least
one candidate reports a relevant strength. Missing ratings use tier fit. Exact model profiles
must never be inherited from a family prefix. Policy scores use tier fit, headroom and provider
continuity. The final choice can retain a resumable owner to avoid reprocessing history.
Keep usage tied to a completed turn in the same native session. An account-level quota window
says nothing about the prefix cache, and a cached token count alone cannot establish expiry.

Managed review (`autoMode.managedReview`) runs reviewers through text generation, not delegated
sessions, because only a text-generation runner can promise a fresh session with no tools, MCP
servers, hooks, history or workspace folder. A runner opts in with `fromRunner(..., { isolatedReview:
true })`; only Claude does today. A read-only sandbox is not isolation: Codex can still read the disk,
so it must not opt in. Without an opted-in reviewer the turn plans Single rather than falling back
to an unrestricted delegate. Slots are admitted and settled by the orchestrator under the lead
thread's lock, using the pure rules in [`autoReview.ts`](../../packages/shared/src/autoReview.ts).

## Cross-provider traps and testing

Prove adapter behavior with replay fixtures recorded from the real provider and replayed through the
real orchestrator, adapter, and projections. Hand-written protocol frames guess at wire behavior; use
unit tests for pure logic and failure paths a real provider cannot trigger on demand. Drive new
adapter tests through `@drgloo/provider-testing/adapterHarness`, wire every `ProviderAdapter`
into `@drgloo/provider-testing/adapterContract` for shared lifecycle and fault conformance, and
reuse `@drgloo/provider-acp/testing` (`makeAcpContractDriver`, `AcpScript`) across ACP flavors
instead of copying runtime stubs or JSON-RPC frame builders.

Traps that have broken multiple adapters:

- **Lazy config advertisement.** Providers often advertise options only after a session opens or a
  model runs. Wait for advertisement before applying settings, and skip unoffered stored options
  rather than failing.
- **`"Default"` is a sentinel, not a model ID.** Never send it to a provider; clear or reset the
  session's model selection instead.
- **Early Stop.** Cancelling before the provider registers the prompt can be ignored or strand a
  session. Gate cancellation on the provider's turn-started signal.
- **Work outliving a turn.** Background tasks, subagents, and provider-initiated continuations can
  report after Tempo's turn settles. Route subagent updates by subagent (not active run), request
  continuations when needed, and report pending background work so idle cleanup does not kill the
  session. A detached server the agent started, such as a dev server or a database, also ends with the
  provider process (a shared one ends with its last thread), and no provider reports it. Check for a listening one before any optional
  process replacement.
- **Terminal settlement.** Every terminal path (completion, Stop, provider error, process exit) must
  settle open tool calls, subagents, and pending requests.
- **Usage limits.** Classify quota limits as `usage_limit` (with reset time when available)
  rather than generic failures. When the provider tells a short rate limit apart, keep the
  ordinary failure class and set `rateLimited` on the event.
- **Symlinked workspaces.** Test symlinked paths (such as macOS `/tmp`); providers that compare
  canonical paths break if cwd handling disagrees.
