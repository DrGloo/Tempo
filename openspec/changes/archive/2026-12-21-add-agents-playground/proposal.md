## Why

Tempo can launch independent model comparisons and delegate tasks to children, but coordinating peers still requires someone to relay feedback and decide who edits next. Agents Playground lets a user bring several agents into one conversation to discuss, implement and verify a goal in the same workspace.

## What Changes

- Create a Playground with a goal, a shared checkout, ordered roles and a finite turn allowance. Allow repeated and mixed provider/model choices.
- Give each participant a persistent thread. Share attributed replies and user guidance in one timeline, with one participant working at a time.
- Show the active speaker, upcoming turns, workspace changes, pending decisions and remaining allowance. Support pause, resume, guidance and stop from connected devices.
- Reserve a final turn for results, verification and unresolved disagreements. Preserve partial work and explain interruptions.
- Keep normal threads, delegation, Auto mode and workflows unchanged.

## Capabilities

### New Capabilities

- `agents-playground` — Goal-driven, turn-based collaboration in one workspace with durable history and human control.

### Modified Capabilities

None.

## Impact

Add server-side coordination and local persistence, shared contracts and client state, scoped RPC and automation access, web and desktop views, and mobile controls. Participating providers receive shared conversation content and can work with the selected files under existing permissions. Each turn can consume provider quota. No new hosted service or telemetry is required.
