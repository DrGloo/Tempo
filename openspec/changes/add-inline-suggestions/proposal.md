## Why

Tempo's File Editor lets users edit files directly, but offers no help while typing. Cursor Tab and Copilot Next Edit Suggestions have made inline predictions an expected part of an editor. `@pierre/diffs/edit`, which the File Editor is already built on, ships an `editPrediction` pipeline (request building, ghost text, Tab to accept, one undo step) that Tempo does not use yet, so most of the hard UI work is already paid for.

## What Changes

- Add inline suggestions to the web and desktop File Editor: ghost text and nearby multi-line edits appear after a typing pause, Tab accepts, Escape dismisses.
- Add an `inlineSuggestionsEnabled` server setting, **off by default**, with a toggle in Settings → Labs.
- Add an `inlineSuggestionsModelSelection` model slot, shown with the other text tasks in Text Generators settings. Suggestions run only on Text Generators (direct HTTP model APIs), never on CLI coding agents, which start too slowly to be useful here.
- Add a server edit-prediction service and RPC: the editor sends a bounded excerpt around the cursor plus recent edit history; the owning environment's server prompts the model and returns the rewritten editable region. Cancelling in the editor interrupts the server request.
- Keep suggestions alive while the user types through them: a client cache narrows the current suggestion instead of discarding it and asking again on each keystroke.
- Carry recent edits across files in the same workspace so a change in one file can inform a suggestion in the next.
- Never send secret-bearing files (`.env`, keys, credentials) for prediction, enforced in both the editor and the server.
- Fix the Escape handling in the File Editor so the first Escape dismisses a visible suggestion and keeps the caret, and the next Escape blurs the editor as it does today.

Out of scope: offscreen "Tab to jump" suggestions, a subtle/on-demand mode, per-project opt-out, the workflow definition editor, and mobile (its file view is read-only).

## Capabilities

### New Capabilities

- `inline-suggestions`: How suggestions behave in the File Editor: when they appear, accepting and dismissing, typing through, cross-file history, excluded files, and the settings that turn the feature on and pick its model.
- `edit-prediction-service`: The server side: the prediction RPC, which models may serve it, prompt and response contract, cancellation, limits, and the server-side guards.

### Modified Capabilities

None. `openspec/specs/` has no existing capabilities.

## Impact

- `packages/contracts`: two new server settings and their patches, a new RPC method with input/output schemas, guarded scope entry.
- `apps/server`: new `EditPrediction` service beside `textGeneration/`, a low-latency generate path on the text generator drivers (small output limit, OpenAI Predicted Outputs where supported), a thin WS handler, prompt text.
- `apps/web`: `FilePreviewPanel.tsx` wires an `EditPredictProvider` into `Editor`; new provider module (RPC call, typing-through cache, workspace edit history); `fileEditorDismissal.ts` Escape fix; Labs toggle; new task row in `TextGeneratorsSettings.tsx`; translations.
- `apps/desktop`: no code of its own; it inherits the web change.
- `apps/mobile`: none. Files are read-only and Labs settings are not exposed there.
- `evals/`: new cases for the prediction prompt, since it is model-facing text.
- `docs/user/`: a short page on turning the feature on and choosing a model.
- Privacy: file excerpts leave the machine only to the text generator the user configured and selected. No new telemetry.
- Dependencies: none added. `@pierre/diffs` stays at its current patched version.
