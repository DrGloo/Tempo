## 1. Preview single-flight

- [ ] 1.1 Add per-page in-flight snapshot coalescing/queue in `ServerBrowser` capture path
- [ ] 1.2 Align desktop preview manager if it can overlap the same captures
- [ ] 1.3 Tests or deterministic harness for overlapping snapshot requests

## 2. Storage cleanup leases

- [ ] 2.1 Cap measure walk concurrency
- [ ] 2.2 Release/avoid workspace lease during measure; lease only around remove
- [ ] 2.3 Eliminate redundant double full walks where possible
- [ ] 2.4 Tests with fixture worktrees

## 3. Terminal fan-out

- [ ] 3.1 Replace global listener fan-out with session-keyed publish
- [ ] 3.2 Keep sanitization fast-path for plain text
- [ ] 3.3 Tests for multi-terminal isolation and attach snapshot behavior

## 4. MCP defaults

- [ ] 4.1 Default deferred tool listing for provider sessions when supported
- [ ] 4.2 Make `pull_request_read` activity/diff opt-in via `include`
- [ ] 4.3 Docs/user or MCP description updates for deferred listing / include flags
- [ ] 4.4 Tests for default vs include paths

## 5. Verification

- [ ] 5.1 Targeted server tests per subsystem
- [ ] 5.2 `vp run check:changed`
