# handoff-instruction-retention Specification

## Purpose

Keep the user’s task, decisions and verification evidence available when a conversation moves to another model with a limited history budget.

## Requirements

### Requirement: Preserve the task behind a continuation

Bounded history selection SHALL prioritize the latest substantive user request behind a chain of bare continuations, skipping usage-limit resumes and bare compaction commands. It MUST preserve chronological output, intact messages, omission accounting and the existing budget.

#### Scenario: Constrained handoff

- **WHEN** “continue” follows a revised instruction and the budget cannot also hold a long assistant answer
- **THEN** the revised instruction takes precedence over the answer and earlier requests

#### Scenario: Qualified continuation

- **WHEN** the user says “continue with the mobile fix only”
- **THEN** the full message remains the highest-priority instruction

### Requirement: Keep evidence with the task

The selector SHALL prioritize the latest answer over bare acknowledgements and reserve space when available for explicitly marked decisions, outstanding work and verification evidence ahead of repetitive history.

#### Scenario: Intervening progress

- **WHEN** progress messages separate an implementation request from a decision, plan and test failure that together fit the budget
- **THEN** the handoff keeps those records intact and in order

### Requirement: Distinguish excerpts from complete history

When an important message cannot fit, Tempo SHALL use remaining space for a labeled, bounded quotation where possible. It MUST preserve the original omission and recovery ID without recording the excerpt as a fully delivered message.

#### Scenario: Oversized user message

- **WHEN** an oversized request is prepared and the delivery budget shrinks
- **THEN** any excerpt remains within the budget, identifies its role and stays separate from intact items
