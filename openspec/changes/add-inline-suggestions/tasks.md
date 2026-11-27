## 1. Contracts and shared

- [x] 1.1 Add `inlineSuggestionsEnabled` (default `false`) and `inlineSuggestionsModelSelection` (`NullOr(ModelSelection)`, default `null`) to `ServerSettings` and the settings patch in `packages/contracts/src/settings.ts`, with decode tests for defaults
- [x] 1.2 Add the edit prediction RPC method, input schema (path, excerpt, cursor offset, editable range, edit history, project identity) with size limits, and output schema (`replacement: string | null`) in `packages/contracts`
- [x] 1.3 Add the method to `CLIENT_GUARDED_RPC_SCOPES` under the workspace file write scope
- [x] 1.4 Add the sensitive file matcher to `packages/shared` with tests for `.env*`, key/cert files, and credential/secret names

## 2. Server

- [x] 2.1 Add a `predict` operation to `TextGeneratorDriver` for `openaiCompatible` (small output cap, temperature 0, `prediction` field) and `anthropic`, with a short timeout
- [x] 2.2 Retry once without `prediction` when an OpenAI-compatible endpoint rejects it, and remember that per generator in memory; test both paths
- [x] 2.3 Write the prediction prompt builder and strict response parser (no-change token, code fence stripping, marker and size rejection) with unit tests
- [x] 2.4 Implement the `EditPrediction` service: setting check, sensitive path guard, text-generator-only resolution with no fallback, prompt, driver call, parse
- [x] 2.5 Add the thin WS handler and confirm a client abort interrupts the model HTTP request
- [x] 2.6 Service tests: disabled setting, missing or non-generator selection, sensitive path, oversized input, timeout, malformed output, no content in logs
- [x] 2.7 Read `evals/README.md` and add eval cases for the prompt: completion, nearby follow-up edit, no change, no marker leakage

## 3. Web: provider

- [x] 3.1 Add `createEnvironmentRpcCommand` for the prediction method, with `AbortSignal` wired to RPC cancellation
- [x] 3.2 Implement replacement → `TextEdit[]` + `newCursor` conversion (minimal diff, absolute positions) with unit tests for insert, mid-line insert, multi-line replace, delete, and CRLF
- [x] 3.3 Implement the typing-through cache as a pure function over `(cached, request)` and test prefix typing, auto-closed pairs, divergence, and caret moves
- [x] 3.4 Implement the per-workspace in-memory edit history ring and merge other files' hunks into the RPC input; test bounds and exclusion of sensitive files
- [x] 3.5 Assemble `createInlineSuggestionProvider` so failures and timeouts resolve to no suggestion without surfacing errors

## 4. Web: editor integration

- [x] 4.1 Pass `editPrediction` (`mode: "eager"`, provider, sensitive `exclude`) to the editor in `FilePreviewPanel.tsx` only when the file is editable, the setting is on, a model is selected, and the client has permission
- [x] 4.2 Make the option react to setting and model changes without reloading, removing any visible suggestion when turned off
- [x] 4.3 Fix `fileEditorDismissal.ts` so Escape with a visible suggestion dismisses only the suggestion; test first and second Escape
- [x] 4.4 Browser test: suggestion renders from a stubbed provider, Tab accepts as one undo step, Tab indents when nothing is shown

## 5. Settings UI

- [x] 5.1 Add the Labs row (`serverScoped`, `ScopedSwitch`, searchable) with the "choose a model" hint and link when no model is selected
- [x] 5.2 Add the inline suggestions task to `TASKS` in `TextGeneratorsSettings.tsx`, limited to text generator models and allowing "none"
- [x] 5.3 Translate new copy and run `vp run i18n:generate` and `vp run i18n:check`

## 6. Docs and verification

- [x] 6.1 Add a short `docs/user/` page: what it does, how to turn it on, picking a fast model, which files are skipped
- [x] 6.2 Run `vp run typecheck` and `vp run check:changed`
- [ ] 6.3 Walk the flow in the real web app with `test-tempo-app` against a text generator: enable, type, accept, type through, dismiss with Escape, edit a `.env` file, disable
- [ ] 6.4 Confirm the same flow from a second browser connected remotely makes no direct model calls
