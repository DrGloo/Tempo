## Why

Short diagnostic questions can select a lightweight lead even when Auto recognizes a difficult debugging task. When the lead changes, a tie can force an avoidable provider switch, and a bounded history can lose the instruction behind “continue”.

## What Changes

- Prioritize explicit diagnostic and high-risk work over short lookup phrasing, while keeping routine navigation inexpensive.
- Prefer a model on the current provider instance when equally ranked replacements qualify.
- Give the substantive request behind a brief continuation priority in bounded history.

## Capabilities

### New Capabilities

- `handoff-instruction-retention` preserves task intent during history selection.

### Modified Capabilities

- `auto-turn-planning` refines demand classification and replacement ranking.

## Impact

Shared routing affects Auto lead selection across clients. Provider-core history selection also applies to manual switches that use the same budget. No new provider calls, storage, wire changes or settings.

## Benchmark follow-up

The first replay exposed overclassification of lookups, underclassification of diagnosis and lost replies after continuations. Extend local intent detection, reuse previous demand for short actions and prioritize structured evidence. Provide an opt-in, synthetic live evaluation for Codex and Claude. Ordinary routing remains local.

## Broader coverage

Support common task phrasing in the client languages, skip redundant catalog work, preserve bounded excerpts of oversized tasks and answers, and expand the opt-in evaluation. The optional history field is backward compatible.
