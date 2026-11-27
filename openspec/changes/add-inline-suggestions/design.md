## Context

The File Editor (`apps/web/src/components/files/FilePreviewPanel.tsx`) is built on `Editor` from `@pierre/diffs/edit` (1.7.0-beta.4, patched). That class accepts `EditorOptions.editPrediction = { mode, provider, include, exclude }`, which Tempo does not set today. With a provider set, the library already:

- records recent edits as unified-diff hunks, tagged `user` or `prediction`;
- debounces, then calls `provider.predict(request, { signal })` with a bounded `excerptText`, `cursorOffsetInExcerpt`, `editableRange`, and `editHistory`;
- aborts the signal when the document or caret changes;
- renders `{ edits: TextEdit[], newCursor }` as ghost text, mid-line insertions, and replacements, with virtualizer spacers;
- accepts on Tab as one undo step and asks for the next prediction straight away.

So the work is the provider behind `predict`, the server path it calls, the settings, and three gaps the library leaves: typing-through, cross-file history, and Tempo's own Escape handler.

Constraints:

- **Remote ready.** The browser may be on another device. It must not hold API keys or call a model endpoint. All inference goes through the owning environment's server.
- **Local first.** Excerpts go only to the model the user configured. No telemetry.
- **Latency.** A suggestion that takes seconds is useless. CLI providers (`claude -p`, `codex exec`) spawn a process per call and take 2–8 s cold. Text Generators (`apps/server/src/textGeneration/TextGenerators.ts`) call OpenAI-compatible or Anthropic HTTP APIs directly.
- **Wire budget.** One request per typing pause, so payloads must stay small.

## Goals / Non-Goals

**Goals:**

- Cursor/Copilot-style suggestions in the web and desktop File Editor: completions at the caret and nearby multi-line edits, Tab to accept, Escape to dismiss.
- Off by default; one toggle and one model picker.
- Works unchanged over local, LAN/Tailscale, and SSH connections.
- Suggestions survive typing through them.

**Non-Goals:**

- Offscreen "Tab to jump" (needs changes inside `@pierre/diffs`; revisit after V1).
- The library's `subtle` (hold Alt) mode. V1 is `eager` only.
- Per-project opt-out. The sensitive-file guard covers the urgent case.
- CLI coding agents as a suggestion backend.
- `WorkflowDefinitionEditor` and the mobile file view (read-only).
- Retrieval beyond recent edits (no embeddings, no language-server context).

## Decisions

### 1. Use `@pierre/diffs` `editPrediction`; do not build a ghost-text layer

The library owns rendering inside its shadow DOM and virtualizer. An overlay built outside it would have to re-solve wrapping, row spacing, and undo. We pass a provider and stay on the public option.

_Alternative:_ a custom overlay. Rejected: large, fragile, and duplicates shipped code.

### 2. Text Generators only, with a dedicated model slot

`inlineSuggestionsModelSelection` is `NullOr(ModelSelection)`, default `null`. Unlike `speechPostProcessingModelSelection`, `null` does **not** follow `textGenerationModelSelection`: that slot is often a CLI agent, and silently spending a subscription on every typing pause is the wrong default. `null` means "pick a model first".

The server resolves the selection with `TextGenerators.runner`-style lookup and fails if the id is not a text generator. It does not go through `TextGeneration.generate`, whose fallback logic can land on a CLI provider.

_Alternative:_ allow warm agent sessions as a fallback. Rejected: slow, burns rate-limit windows, and adds a second code path for a worse result.

### 3. A separate low-latency generate path on the drivers

The existing driver `generate(connection, model, prompt)` uses `max_tokens: 8192`, a long timeout, and structured-output prompting. Predictions need a small output cap, `temperature: 0`, a short timeout (about 5 s, tuned during implementation), and for `openaiCompatible` the `prediction: { type: "content", content: <editable text> }` field so unchanged lines decode fast. Add a `predict` operation to `TextGeneratorDriver` rather than overloading `generate` with options.

Endpoints that reject `prediction` (HTTP 400) are retried once without it, and the generator id is remembered in memory so later calls skip the field.

### 4. New `EditPrediction` Effect service and one RPC

`EditPrediction.predict` (`Effect.fn("EditPrediction.predict")`) does: read settings → check enabled → check path against sensitive patterns → resolve text generator → build prompt → call driver → parse. The WS handler is a thin wrapper. The RPC is unary; WS RPC interruption already maps a client abort onto fiber interruption, which aborts the HTTP request.

It is its own service, not a `ProviderTextGeneration` operation, because every CLI adapter would otherwise need a stub for something it must never run.

### 5. Wire shape: excerpt in, replacement text out

Input mirrors `EditPredictRequest` (`path`, `excerptText`, `cursorOffsetInExcerpt`, `editableRange`, `editHistory`) plus `projectId`/workspace identity. `version`, `eol`, and `excerptStartLine` stay on the client. Schema limits bound `excerptText` and history size.

Output is `{ replacement: string | null }` for the editable range. The client diffs `replacement` against the current editable text into minimal `TextEdit[]` with absolute positions and computes `newCursor` (end of the last changed span). The client has the document and the `diff` dependency already; the server does not need document coordinates.

_Alternative:_ server returns `TextEdit[]`. Rejected: bigger payload, and the server would need line/offset bookkeeping it otherwise never touches.

### 6. Prompt: xtab-style window rewrite

Follow the shape `vscode-copilot-chat` uses for next-edit suggestions: recent edit diffs, then the excerpt with the editable region between markers and a cursor marker, and an instruction to reply with either a no-change token or the rewritten region only. The prompt lives next to the service with the other text generation prompts and gets eval cases (see `evals/README.md`) for: plain completion, nearby follow-up edit, no-change, and not leaking the markers.

Parsing is strict: strip one optional code fence, reject output containing markers or far larger than the region, treat anything else unparseable as no change.

### 7. Client provider module with a typing-through cache

A new module under `apps/web/src/components/files/` exports `createInlineSuggestionProvider(...)` returning an `EditPredictProvider`. Because the library cancels and re-debounces on every keystroke, the provider keeps the last result as `{ path, baseText of editable region, replacement }`. On the next `predict`:

- if the current editable text is still consistent with the cached replacement (the user typed a prefix of what was predicted, including an auto-closed pair), resolve immediately with the remaining edits and send nothing;
- otherwise call the RPC with the signal, and cache the answer.

This is a pure function over `(cached, request)` and is unit-tested without a browser. One cache entry per editor is enough.

_Alternative:_ port Copilot's general edit rebasing. Rejected for V1: the prefix case covers the flicker that makes the feature feel broken.

### 8. Cross-file history: a small per-workspace ring buffer

The library resets history per document. The provider module holds an in-memory ring (about 10 hunks) keyed by environment + workspace root, fed from each request's `editHistory`, and prepends other files' recent hunks (with their paths) when building the RPC input. Excluded files never enter it. Nothing is persisted; it dies with the tab.

"Recently viewed snippets" from Copilot are left out; edits carry most of the signal for much less payload.

### 9. Settings ownership

- `inlineSuggestionsEnabled`: `ServerSettings`, default `false`, same precedent as `promptSuggestionsEnabled` — it spends that environment's tokens and sends that environment's files. Row in `LabsSettingsPanel.tsx` with `serverScoped` and `ScopedSwitch`.
- `inlineSuggestionsModelSelection`: `ServerSettings`, new entry in `TASKS` in `TextGeneratorsSettings.tsx`, with the picker limited to text generators.

The editor reads both from the environment's settings and passes `editPrediction` only when enabled and a model is selected. Changing either rebuilds the option (the library reads options on update; confirm during implementation, otherwise key the editor on it).

### 10. Sensitive files: one pattern list in `packages/shared`

A single exported matcher is used for the library's `exclude` option on the client and for the guard in `EditPrediction.predict`. Patterns: `.env`, `.env.*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`, and names containing `credentials` or `secret`.

### 11. Escape

`installFileEditorDismissal` listens in the capture phase, calls `stopImmediatePropagation`, and blurs — so the library's own Escape handling for predictions never runs. The handler gains a check: if the editor shows a prediction, return without stopping propagation and let the library dismiss it. If the library exposes no public way to ask, detect the prediction's rendered marker in the shadow root; extend the existing `@pierre/diffs` patch only as a last resort.

### 12. Permissions

Add the method to `CLIENT_GUARDED_RPC_SCOPES` under the scope that guards workspace file writes, and gate the provider with `permissionAtom` so read-only guests never send requests.

## Risks / Trade-offs

- [Users without a text generator see a toggle that does nothing] → The Labs row states the requirement and links to Text Generators settings when no model is selected.
- [Slow or weak models give late or poor suggestions] → Short timeout, quiet failure, and a docs note recommending fast models. No quality gating in V1.
- [Token spend on every pause] → Off by default, explicit model choice, typing-through cache removes most repeat requests, library debounce stays.
- [`@pierre/diffs` is a beta; `editPrediction` may change] → All library contact sits in one provider module and one option object; the version is already pinned and patched.
- [Sensitive patterns miss a secrets file with an ordinary name] → Accepted for V1; the feature is opt-in and the excerpt goes only to the user's chosen model. Per-project opt-out is the follow-up if this bites.
- [Predicted Outputs unsupported on some OpenAI-compatible servers] → One retry without the field, remembered per generator.
- [Escape change regresses editor dismissal] → Covered by tests for both Escape presses.
- [Model returns a rewrite that touches text outside the region or echoes markers] → Strict parsing; the library also rejects edits outside `editableRange`.

## Open Questions

- Exact timeout and output cap: settle with measurements against one hosted and one local generator.
- Whether the library exposes prediction-visible state publicly, or the Escape fix needs the DOM check (Decision 11).
- Whether a status hint in the editor toolbar (suggestions on/off for this file) is wanted; not in V1 unless testing shows confusion.
