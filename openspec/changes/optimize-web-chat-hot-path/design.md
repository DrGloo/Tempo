## Context

Streaming text is already isolated via quiet atoms and `ThreadTimeline`. Remaining cost: ChatView subscription hub, full timeline derivation on structural misses, whole-draft composer subscriptions, and full-store draft persist partialization every debounce.

## Goals / Non-Goals

**Goals:**

- Reduce ChatView re-execution surface for non-streaming updates.
- Make common live-tool updates hit incremental row patches instead of full derive.
- Make keystrokes update prompt state without re-rendering unrelated composer chrome or rewriting the entire persisted draft blob.

**Non-Goals:**

- Replacing LegendList or removing `getItemType` / selection pinning.
- Adding manual `useMemo`/`useCallback` against React Compiler guidance.
- Unifying web and mobile timeline UIs in this change (see mobile change for shared projection).
- Changing multi-tab draft merge semantics.

## Decisions

1. **Split ChatView by ownership**, not by “more hooks.” Timeline host, composer host, and panel chrome become child components with quiet/live boundaries preserved.

2. **Widen incremental timeline patches** for live work-group / tool row updates that today force `deriveMessagesTimelineRows`. Keep fold/compaction in the full path until covered by goldens.

3. **Slice draft store reads**: prompt string vs attachments vs model/actions as separate selectors; persist only dirty draft keys.

4. **Treat existing comments/tests as invariants** (`sameRowsInput`, sharedState-after-hooks, deferred persist).

## Risks / Trade-offs

- **[Risk] Quiet-atom isolation broken → ChatView streams again** → Mitigation: preserve ThreadTimeline ownership of live text; browser scenario proof.
- **[Risk] Timeline ordering/fold bugs** → Mitigation: existing large test matrix must stay green; widen incrementals only with new cases.
- **[Risk] Multi-tab draft loss** → Mitigation: keep merge algorithm; change only which keys are dirty-serialized.

## Migration Plan

- Incremental PRs: store slices → composer → timeline incrementals → ChatView split.
- No schema migration beyond persisted draft shape compatibility.

## Open Questions

- How far to go on ChatView split in one apply vs staged tasks.
- Whether prompt-indexed inline context sets live in the store or a derived atom.
