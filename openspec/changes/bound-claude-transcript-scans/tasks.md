## 1. Metadata-only cursor scan

- [ ] 1.1 Inventory fields required by revert/resume/fork cursor helpers
- [ ] 1.2 Implement metadata-only JSONL projection (no full `message.content` decode) for those paths
- [ ] 1.3 Prefer `locateClaudeTranscript` path; avoid multi-project decode when locate succeeds
- [ ] 1.4 Parity tests against fixtures for cursor identity

## 2. Live miss-detection bounds

- [ ] 2.1 Default to narrow tail; gate wide 32 MB read on real need
- [ ] 2.2 Skip wide read when emitted set is empty/small
- [ ] 2.3 Tests for long terminal exchange vs empty emitted set

## 3. Session messages bound

- [ ] 3.1 Replace unbounded `maxStdoutBytes` with a finite cap
- [ ] 3.2 Controlled error or pagination when over cap
- [ ] 3.3 Tests for over-cap behavior

## 4. Verification

- [ ] 4.1 Claude adapter unit/integration tests for touched paths
- [ ] 4.2 `vp run check:changed`
