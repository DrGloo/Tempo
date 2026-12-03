## 1. Stable invalidation

- [ ] 1.1 Replace per-render `listAppearanceData` object with a stable revision signature
- [ ] 1.2 Bake assistant meta / unsettled markers into presentation rows
- [ ] 1.3 Tests: parent re-render does not change `extraData` identity when inputs unchanged

## 2. Row components

- [ ] 2.1 Split `renderFeedEntry` into typed row components
- [ ] 2.2 Precompute `getItemType` inputs in presentation; remove duplicate presentation resolve
- [ ] 2.3 Feed unit tests for message/tool/fold rows

## 3. Shared projection (incremental)

- [ ] 3.1 Inventory rules identical between `threadActivity` and web `MessagesTimeline.logic`
- [ ] 3.2 Move proven-identical helpers into `packages/client-runtime`
- [ ] 3.3 Wire mobile (and web if low-risk) to shared helpers with goldens

## 4. Nested list / animation budget

- [ ] 4.1 Evaluate flattening or recycling for nested work-log list; implement if UX-acceptable
- [ ] 4.2 Gate entering animations during settling/streaming where safe
- [ ] 4.3 `test-tempo-mobile` pass on expand/collapse, streaming, keyboard

## 5. Verification

- [ ] 5.1 `vp run check:changed`
