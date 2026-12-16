## Context

[VS Code’s reference](https://code.visualstudio.com/docs/agents/reference/chat-pet) mixes status signals, physical play and collectible rewards. Tempo already has Scout art in `packages/shared/src/scout.ts` and an app-wide activity atom in `packages/client-runtime/src/state/scoutActivity.ts`. That atom summarizes connected threads. Reusing its output directly would let an unrelated run change the pet beside a different prompt.

## Goals / Non-Goals

Make a pet feel present without competing with the conversation. Support web, Electron and the React Native thread composer. Preserve keyboard editing, approvals, scroll anchoring, remote operation and idle performance.

Exclude OS overlays, icon changes, audio, third-party pet packs, account sync, prompt analysis and agent tools for controlling the pet. The TUI retains its existing header. This checkout’s Nitro sources expose no standalone thread composer to mount into. Keep shared state portable and revisit when that surface exists.

## Decisions

### Follow one composer

Use the active, editable foreground chat. Drafts support play and typing before a thread exists. Hide the pet on read-only shares, background panes and secondary editors. Bind by environment and thread together, or by draft identity. An explicit switch discards transient state.

```
Scoped thread shell + connection ──┐
Composer edit / focus / visibility ├── shared transition logic ── pose and deadline
Pet interaction and local settings ┘                              │
                                             web SVG or native vector view
```

Select `quietThreadShellAtom(ref)` in the client runtime. Reuse `resolveThreadListStatus`, runtime and connected-environment semantics from Scout. Extract a pure per-shell classifier where useful and leave global aggregation intact. Use the displayed request as the authoritative attention signal. Confirm the quiet selector carries every request transition before depending on it. Subscribe to a narrow request selector if needed. A global stream subscription or transcript scan would spend work on unrelated activity.

Use the following precedence, highest first. Hidden and disconnected states clear pending effects. Disconnection shows a neutral pet.

| Signal                      | Scout                            | Rascal                          |
| --------------------------- | -------------------------------- | ------------------------------- |
| Input or approval needed    | Raised antenna and question mark | Ears up and question mark       |
| Waiting on another task     | Watching an hourglass            | Tail curled around an hourglass |
| Preparing or working        | Checking a tiny terminal         | Studying a folded map           |
| Observed success or failure | Check or concerned face          | High five or drooping ears      |
| Local typing                | Taps keys                        | Scribbles                       |
| Rest or sleep               | Looks around or folds antenna    | Perks up or curls up            |

Only recognize the same run observed active and then terminal while connected and visible. Reconcile late events by identity. Cancel the four-second result on new activity, including a fresh edit. Coalesce edits into a typing signal lasting 900 ms after the last edit. Begin the 20-second idle countdown at the last interaction or return to rest, whichever is later. A prefilled prompt is quiet. A pending request interrupts play and keeps its cue until resolved. Interaction never answers a request.

### Give the pet a safe perch

Anchor a sibling of the editor in the measured composer surface. On web use `ChatView`, `ComposerSurface.Host` and a small edit signal from `ChatComposer`. On React Native use `ThreadComposer` and `ComposerSurface` outside the native text editor. Reserve a stable inset while enabled and include it in overlay measurements. Reuse that space for all poses, including sleep. Keep the transcript bottom visible, respect keyboard insets, and yield to suggestions, banners, attachments, approvals and drag targets. Use a compact perch or temporarily suppress it when space runs out.

```
  … last visible message
                         [Scout]   ← movable along the safe edge
  ╭─────────────────────────────╮
  │ Ask anything…               │
  ╰─────────────────────────────╯
```

Only the pet and menu receive input. Start pointer capture on the pet, distinguish taps from drags by platform movement thresholds and restore the last safe position on cancellation. Use a normalized horizontal coordinate across resizes. Derive a bounded arc from release velocity, allow one edge rebound and recover out-of-bounds drops with a brief return to the perch. Rapid reversals give a brief dizzy pose. Use the same movement intents for focused keys and accessible menu actions. Never install global arrow handlers.

### Separate persistent choices from temporary play

Use a small validated pet preference group through the existing web client settings schema and patch in `packages/contracts/src/settings.ts` and the React Native mobile preferences decoder. Default to disabled, Scout, mint, normal size, automatic reactions, system motion, right-side perch and no accessory. Offer the five Scout palettes and sizes from 60% to 140% in 20% increments. Persist position on release or a completed keyboard move. Keep temporary hiding, animation phases, idle deadlines, input signals and pointer samples in memory. Temporary hiding lasts until recall or the window closes. Disable persists and preserves customization. Reset restores defaults and retains earned items. Provide a separate confirmed action to clear rewards.

Persist three idempotent unlock flags. First direct play earns a heart pin, first completed move a scarf, first observed successful run a star. Display one short star cue per new unlock when safe. Expose the collection through the menu and Appearance, including accessible ways to earn and equip every item. Avoid activity logs, usage counters, cloud storage and automatic equipment changes. No new RPC, MCP, scheduled task or provider behavior is needed.

### Keep movement finite

Use original layered pixel art and shared palette tokens. Render with existing SVG and native vector primitives. A canvas game loop would keep painting during long runs. Instead use short transforms and opacity changes on state transitions, static held poses and a single next-deadline timer. Track gaze only from local pointer movement, with updates coalesced to one per frame. End movement within two seconds. Release capture, listeners, animations and timers on hide, suspension, unmount or scope change. Resume from current facts without replaying missed events.

Reduced motion replaces arcs, tracking and effects with instant placements and static poses. The separate automatic reactions switch freezes activity-driven changes while preserving direct play. Keep ordinary text status and accessible request controls authoritative. Use a labeled button, visible focus, contextual menu and native accessibility actions. Avoid live announcements on each edit.

## Risks / Trade-offs

- A pet can obscure critical controls. Test compact layouts, zoom, split panes, IME and the mobile keyboard. Hide the pet before obscuring controls.
- Shared status logic could alter the app icon. Verify simultaneous conflicting thread states and icon opt-outs independently.
- Rewards can become distracting. Keep them cosmetic, local and optional to wear. Suppress celebration during attention states.
- Theme or pet changes during motion can leave stale callbacks. Scope effects to the mounted pet and cancel before replacing artwork.

## Migration Plan

Ship additive, defaulted preferences. Existing users see no new UI until enabled. Validate missing, invalid and older values field by field. Roll back by removing the mount and commands while leaving stored preferences inert. No server data conversion is required.

## Open Questions

The proposed launch choices are Scout and Rascal, with three accessories shared across both pets. Final silhouettes and accessory contrast need review at the smallest supported size before art production.
