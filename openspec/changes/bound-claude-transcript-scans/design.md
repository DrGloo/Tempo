## Context

Claude resume/revert/fork and live-process reuse read local JSONL transcripts. `0185269f` already drops retained content after decode; decode and multi-project walks remain. Workflow transcript reads are already capped (512 KB)—that pattern should guide cursor scans. `getSessionMessages` currently allows unbounded worker stdout.

## Goals / Non-Goals

**Goals:**

- Metadata-only decode for cursor resolution paths.
- Prefer single located transcript path; avoid decoding every project’s JSONL when locating.
- Bound live miss-detection and session-message reads so long threads cannot spike RSS/event-loop time unboundedly.

**Non-Goals:**

- Changing Claude’s on-disk transcript format.
- Moving ClaudeAdapter into `packages/provider-*`.
- Reworking workflow agent transcript (already bounded).

## Decisions

1. **Project fields at parse time** (uuid, parent, sidechain, blockCount, thinkingOnly, timestamps needed for cursors)—do not Schema-decode full `message.content` for cursor scans.

2. **`locateClaudeTranscript` first**; multi-file append only when locate fails or product requires merge semantics—document if merge remains required.

3. **Adaptive live tail**: use narrow tail by default; wide 32 MB only when prior evidence says the session may have missed large terminal exchanges; skip when emitted set empty.

4. **Bound `getSessionMessages` stdout** with a hard cap + clear error/pagination rather than infinity.

## Risks / Trade-offs

- **[Risk] Wrong resume cursor / orphan thinking** → Mitigation: golden fixtures from real transcript shapes; parity tests vs old decoder on metadata fields.
- **[Risk] Live process kept stale if miss-detect under-reads** → Mitigation: conservative widen triggers; tests for long terminal exchanges.
- **[Risk] Session message API incomplete for huge histories** → Mitigation: explicit bound + error beats silent OOM.

## Migration Plan

- Adapter-internal; no wire changes.
- Rollback by restoring full decode paths behind tests.

## Open Questions

- Exact stdout byte cap for `getSessionMessages` and whether MCP/thread-read callers need pagination now.
- Whether multi-project merge is still required for any cursor path after locate improvements.
