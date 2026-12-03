## Why

The web chat hot path still pays monolith re-render tax: `ChatView` (~4.3k lines, ~200 hooks) rebuilds large prop graphs on non-quiet updates; `deriveMessagesTimelineRows` is a multi-pass rebuild whenever the streaming fast-path misses; and `ChatComposer` / draft store re-run on every keystroke via whole-draft subscription and full-store persist partialization. Streaming text isolation already works—remaining cost is everything around it.

## What Changes

- Split `ChatView` by ownership (chrome / timeline host / composer host / panels) behind stable boundaries without breaking quiet-atom streaming isolation.
- Widen incremental timeline row patches for common live-tool / live-work-group updates so full `deriveMessagesTimelineRows` is rarer on long threads.
- Narrow composer draft subscriptions (prompt vs attachments/model/actions) and dirty-key persist partialization.
- Keep intentional patterns: quiet atoms, `replaceStreamingMessageRows`, LegendList `getItemType` buckets, React Compiler / `useStableCallback`, deferred multi-tab draft merge.

## Capabilities

### New Capabilities

- `web-chat-render-path`: Performance and structural requirements for web chat view composition, timeline row derivation stability, and composer draft update costs.

### Modified Capabilities

- (none)

## Impact

- `apps/web/src/components/ChatView.tsx`
- `apps/web/src/components/chat/MessagesTimeline.tsx`, `MessagesTimeline.logic.ts`, timeline hooks
- `apps/web/src/components/chat/ChatComposer.tsx`
- `apps/web/src/composerDraftStore.ts`
- Browser verification via `test-tempo-app`; existing timeline/composer unit tests
