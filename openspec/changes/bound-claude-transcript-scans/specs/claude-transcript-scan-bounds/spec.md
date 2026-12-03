## ADDED Requirements

### Requirement: Cursor scans decode transcript metadata only

When resolving Claude resume, revert, or fork cursors from on-disk transcripts, the adapter SHALL read only the metadata fields required for cursor identity and ordering and MUST NOT materialize full message content bodies for those scans.

#### Scenario: Revert cursor resolution on a large transcript

- **WHEN** the server resolves a loadable message cursor from a multi-megabyte Claude JSONL transcript
- **THEN** it determines the cursor using metadata fields
- **AND** does not retain decoded full message content from that scan

### Requirement: Transcript location prefers a single resolved path

Cursor scans SHALL prefer a located transcript path for the session over scanning and decoding every project directory under `~/.claude/projects` when a path can be resolved.

#### Scenario: Known session transcript path

- **WHEN** `locateClaudeTranscript` (or equivalent) resolves the session file
- **THEN** the cursor scan reads that file rather than concatenating every matching project transcript

### Requirement: Live miss-detection reads are bounded

Detecting whether a live Claude process missed transcript messages SHALL use a bounded read of the transcript tail. A wider tail MAY be used only when needed for long terminal exchanges, and MUST NOT be the unconditional default when there is no miss-detection work to do.

#### Scenario: Live reuse with empty emitted set

- **WHEN** live-process reuse checks for missed messages and there are no emitted messages to reconcile
- **THEN** the adapter does not perform the wide unbounded-style transcript read

### Requirement: Session message worker stdout is bounded

Claude worker invocations that fetch session messages SHALL enforce a finite maximum stdout size and fail soft or paginate rather than accepting unbounded process output into the server process.

#### Scenario: Extremely large session history fetch

- **WHEN** `getSessionMessages` would exceed the configured stdout bound
- **THEN** the operation fails with a controlled error or returns a bounded page
- **AND** the server does not retain unbounded stdout in memory
