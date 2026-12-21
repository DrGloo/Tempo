## 1. Provider feasibility and contracts

- [x] 1.1 Prove same-model continuation and mixed Codex/Claude handoffs in a disposable shared checkout. Check nested work, permission limits, interruption and terminal reply extraction for every adapter. Gate unsupported configurations with reasons.
- [x] 1.2 Define room, participant, dispatch, public entry, budget, state transition and error schemas in packages/contracts. Include capability negotiation and versioned commands.
- [x] 1.3 Build deterministic Replay fixtures for edit, critique, revision, verification, synthesis and blocked turns.

## 2. Server coordination

- [x] 2.1 Add additive SQLite migration and repository for room versions, participant bindings, delivery cursors, dispatch intents and ordered entries. Verify upgrade and retention.
- [x] 2.2 Implement the pure rotation and budget rules including early finish, reserved synthesis, failed attempts and exhaustion.
- [x] 2.3 Bind persistent participant threads through existing launch and continuation services. Guard competing sends, queues, archive, moves and nested delegation.
- [x] 2.4 Build attributed public handoffs with byte bounds, guidance snapshots and explicit condensed handoff approval. Test private data exclusion.
- [x] 2.5 Add the Effect coordinator and transactional dispatch reconciliation. Prove duplicate completions, restart before acknowledgement and ambiguous delivery handling.
- [x] 2.6 Route approvals and questions to their owning run. Implement pause, resume, failure recovery, workspace drift checks and idempotent targeted stop. Exercise late launch and stop races.

## 3. API and clients

- [x] 3.1 Add scoped RPC commands, paginated history and incremental subscriptions. Test unauthorized reads, stale commands and reconnects.
- [x] 3.2 Expose authorized operations through MCP and scheduled tasks. Read evals/README.md before model-facing changes and run relevant evals for tool use, peer instructions and synthesis.
- [x] 3.3 Add guarded commands, capability checks and shared room state to client-runtime. Verify old-server fallback.
- [x] 3.4 Build web and desktop setup, sidebar entry, palette action and keybinding. Show recipients, checkout, role order, permission ceiling and quota implications before start.
- [x] 3.5 Build the room timeline, controls, participant inspector, diff access, attention states and final report. Check keyboard navigation and screen reader announcements.
- [x] 3.6 Implement mobile setup, roster, timeline, decisions and controls in React Native. Verify transcript recovery at the component level.
  - React Native setup, ordering, inspection, decisions and controls are implemented. iOS and Android component tests retained 101 entries across a disconnect and resumed at the correct cursor through entry 202.
  - Live narrow-screen and native reconnect checks are deferred. Nitro integration and verification remain deferred because this checkout has no runnable Nitro client or navigation entry point.

## 4. Release verification

- [x] 4.1 Translate new strings, check localization and document setup, public content sharing, limits, stop behavior and remaining file changes.
- [x] 4.2 Run focused desktop integration tests and web Replay scenarios. Verify same-provider and mixed-provider flows, multi-client control, LAN and SSH reconnects on the development host.
  - Verified same-provider and mixed-provider rooms, stale commands and two web clients. Separate Replay runs recovered the final report and one copy of the missed guidance after interruptions through a local SSH tunnel and a host-only connection via the LAN address.
  - Desktop environment, authentication and SSH integration tests passed. A coordinator regression test checks guidance retries, incremental history and stale resume rejection after another client advances the room version.
  - Deferred native verification includes standalone Electron and mobile Replay runs and physical two-device testing. The two web clients ran on one machine.
- [x] 4.3 Measure long transcript payloads and rendering, confirm idle rooms do no provider work and rehearse disabling starts with live rooms.
