## 1. Draft store slices

- [ ] 1.1 Split composer draft selectors so prompt, attachments, and model/actions are independently subscribable
- [ ] 1.2 Update `ChatComposer` to use narrow subscriptions for prompt typing
- [ ] 1.3 Persist only dirty draft keys while keeping multi-tab merge
- [ ] 1.4 Unit tests for selector isolation and dirty persist

## 2. Timeline incrementals

- [ ] 2.1 Identify live-tool / live-work-group updates that currently miss `replaceStreamingMessageRows`
- [ ] 2.2 Widen incremental patch path with goldens covering those cases
- [ ] 2.3 Keep fold/compaction on full derive until separately covered
- [ ] 2.4 Existing MessagesTimeline logic tests stay green; add cases for new incrementals

## 3. ChatView ownership split

- [ ] 3.1 Extract timeline host / composer host / panel chrome components without breaking quiet atoms
- [ ] 3.2 Ensure ChatView no longer owns per-token text subscriptions
- [ ] 3.3 Browser pass with `test-tempo-app` on streaming + typing + tool progress

## 4. Verification

- [ ] 4.1 `vp run check:changed`
- [ ] 4.2 Capture before/after notes for Fable review (optional flamegraph if available)
