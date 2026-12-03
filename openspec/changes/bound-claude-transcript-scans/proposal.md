## Why

Claude adapter paths that only need resume/revert/fork cursors still stream whole JSONL transcripts and Schema-decode full `message.content`, then discard it. Commit `0185269f` already shrinks retained metadata after decode, but decode and multi-project walks remain. Live process reuse can also read up to 32 MB of transcript and `JSON.parse` every line; `getSessionMessages` allows unbounded stdout—event-loop and memory spikes on long sessions.

## What Changes

- Decode transcript metadata only for revert/resume/fork cursor resolution (uuid/parent/sidechain/block counts/thinking-only flags), following the field-projection pattern already used for usage JSONL / workflow transcript caps.
- Prefer `locateClaudeTranscript` (single path) over walking every `~/.claude/projects/*` when possible; stop after the newest matching file.
- Soften or adaptively cap the live miss-detection tail (2 MB / 32 MB) and avoid wide reads when the emitted set is empty/small.
- Bound `getSessionMessages` worker stdout; fail soft or paginate rather than `Number.POSITIVE_INFINITY`.

## Capabilities

### New Capabilities

- `claude-transcript-scan-bounds`: Bounds and metadata-only scanning rules for Claude transcript I/O used by resume, revert, fork, live-process reuse, and session message reads.

### Modified Capabilities

- (none)

## Impact

- `apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts` (`readTranscriptEntries`, `toClaudePersistedEntry`, `liveProcessMissedTranscriptMessages`, worker runners)
- Resume/fork/rollback correctness tests and Claude adapter fixtures
- Server CPU/RSS during Claude turns (`scripts/server-metrics.ts` when touching soak paths)
