## 1. Demand classes

- [ ] 1.1 Read VCS status broadcaster / `GitVcsDriverCore` refresh paths and document current HEAD vs index vs totals triggers in design notes if anything diverges
- [ ] 1.2 Introduce explicit demand distinction: lightweight local status vs Changes totals
- [ ] 1.3 Tests: index churn without totals demand does not call totals helpers

## 2. Debounced working-tree refresh

- [ ] 2.1 Debounce index-driven lightweight status refresh under burst edits
- [ ] 2.2 Keep HEAD-driven branch updates prompt
- [ ] 2.3 Schedule totals on SC demand, idle/settle, and/or turn end per design
- [ ] 2.4 Preserve untracked-totals failure backoff behavior

## 3. Remote/fetch contention (lightweight)

- [ ] 3.1 Coalesce automatic fetch work by `gitCommonDir` where safe
- [ ] 3.2 Tests or metrics note for multi-worktree subscribe behavior

## 4. Verification

- [ ] 4.1 Unit/integration tests for watch → refresh matrix
- [ ] 4.2 Manual or scenario check: agent edits files with SC open vs closed
- [ ] 4.3 `vp run check:changed`
