# auto-review-execution Specification

## Purpose

Give an Auto lead bounded, isolated checks of a specific draft while the lead retains responsibility for edits and verification.

## Requirements

### Requirement: Plan only feasible reviews

Tempo SHALL select a workflow locally without model calls. Automatic reviews MUST respect user and project restrictions, capacity, workspace eligibility and enforceable isolation. Reviewers MUST differ from the author and each other by driver and model identity considered together, accounting for known aliases. Prefer distinct declared families without guessing unknown ones.

#### Scenario: Routine or excluded turn

- **WHEN** a turn is light, unclassified, a slash command, in plan mode, under Speed or Cost efficient, disallows delegation or lacks delegation support
- **THEN** Auto selects single and starts no automatic review

#### Scenario: A valid pair behind the top choice

- **WHEN** a deep Quality turn has two slots and the best standard reviewer is also the only deep reviewer but another eligible standard reviewer exists
- **THEN** Auto plans critique with the deep reviewer and the other standard reviewer

#### Scenario: Reduced capacity

- **WHEN** an otherwise eligible deep turn has only one free slot
- **THEN** Auto plans cascade if a qualified independent standard reviewer exists and single otherwise

#### Scenario: Provider changes after planning

- **WHEN** a reviewer becomes scarce, excluded or unavailable before dispatch
- **THEN** Tempo rechecks eligibility and independence and records a skip if no safe substitute fits

### Requirement: Bound and isolate automatic review

The server SHALL admit at most two automatic helper starts across judges, critics and repairs per logical turn including reroutes, subject to the existing concurrent cap. Each start MUST belong to a live lead slot and receive at most 16 KiB of focused UTF-8 task material in a fresh session without inherited conversation, tools, delegation or write access.

#### Scenario: Unsupported isolation or excessive input

- **WHEN** an adapter offers only supervised execution or a brief exceeds the byte limit
- **THEN** no review starts on that request and the lead receives the specific reason

#### Scenario: Concurrent retries

- **WHEN** duplicate calls race for a slot and one admitted reviewer fails before work
- **THEN** the duplicate consumes no extra start and any eligible reroute consumes the remaining budget before a further check can start

#### Scenario: Explicit delegation

- **WHEN** the user explicitly requests a separate task or review of a sibling
- **THEN** existing delegation rules apply and that task cannot count as evidence for the lead draft

### Requirement: Escalation requires evidence

Cascade SHALL favor an efficient capable draft subject to root continuity. A read-only judge MUST return an evidence-backed score from 1 to 5. Only a valid score below 3 with a concrete defect permits a stronger isolated repair. Critique SHALL send the same draft revision to two parallel critics with distinct scopes. The original root MUST verify and reconcile results and retain sole authority to apply changes within user permissions.

#### Scenario: Accepted draft

- **WHEN** a judge returns a supported score of 3 through 5 for the current revision with no contradictory blocking finding
- **THEN** the root receives acceptance and no repair starts

#### Scenario: Rejected draft

- **WHEN** a judge scores the current draft 1 or 2 with a concrete defect and a distinct stronger frontier candidate and budget remain
- **THEN** the lead requests a focused corrected draft or patch from that model and verifies the proposed repair before use

#### Scenario: No safe escalation

- **WHEN** a valid rejection has no stronger eligible candidate or no remaining budget
- **THEN** the lead handles the defect and reports unresolved limitations without claiming an independent repair

#### Scenario: Inconclusive evidence

- **WHEN** the result is malformed, contradictory, lacks evidence or concerns an outdated draft
- **THEN** Tempo records no acceptance and starts no automatic repair on that evidence

#### Scenario: Disagreement

- **WHEN** two critics disagree
- **THEN** the original root reconciles both results, revises as needed and verifies the draft without automatically starting another critic or writer

### Requirement: Distinguish plans from outcomes

Tempo SHALL project actual attempts, reasons and verdicts separately from planned slots across web, desktop and both mobile clients. It MUST close abandoned slots, enforce a 90-second deadline per automatic attempt from reservation across restarts and prevent late completions from reopening settled work.

#### Scenario: Lead omitted the review

- **WHEN** a lead finishes without requesting a planned review
- **THEN** the slot shows skipped and no post-answer review launches

#### Scenario: Partial review after reconnect

- **WHEN** one critic completes and another expires while a client disconnects
- **THEN** Tempo cancels the expired attempt, releases capacity on settlement and shows one completion and one timeout after reconnect

#### Scenario: Stop during review

- **WHEN** the lead is stopped during a review and a result arrives later
- **THEN** pending reviews are cancelled and the late result cannot trigger a continuation

#### Scenario: Legacy history

- **WHEN** a historical run contains only a workflow name
- **THEN** clients show no inferred review completion or verdict

### Requirement: Preserve slots across delegated completion

The server SHALL bind automatic slots to a logical user turn across authorized completion runs. It MUST serialize admission with ordinary delegation, cancellation and rerouting. A reserved start consumes budget permanently. A wait timeout MUST NOT end the underlying task or create a new budget.

#### Scenario: Asynchronous judge

- **WHEN** a lead yields, a judge returns a valid rejection and the completion resumes the lead
- **THEN** the same root receives the result once and can use only the original remaining repair slot

#### Scenario: Conflicting calls or stale owner

- **WHEN** a different payload claims an occupied slot or an earlier delivery generation requests another helper
- **THEN** Tempo rejects the request without a new start or charge

#### Scenario: Simultaneous critique and ordinary delegation

- **WHEN** another delegation consumes the last free slot after one critic starts
- **THEN** the cap holds, the partial critique is visible and no repair is substituted

#### Scenario: Generic recovery competes with timeout

- **WHEN** a helper deadline elapses during a restart and a child retry or limit timer is pending
- **THEN** timeout wins, no helper restarts and uncertain cancellation continues counting against capacity until reconciled

#### Scenario: Mixed cohort

- **WHEN** an automatic review expires while an ordinary sibling is still running
- **THEN** the review settles once without disposing the sibling's valid delivery

### Requirement: Bind evidence to the reviewed material

The server MUST bind the reviewed draft bytes to the slot independently of review focus, validate returned structured data within 16 KiB UTF-8 and treat it as untrusted. A proposed patch SHALL require root verification of current content and user authority before application.

#### Scenario: Divergent drafts

- **WHEN** the second critic receives different draft bytes or a repair refers to another verdict
- **THEN** the conflicting request is rejected and the UI cannot report consensus

#### Scenario: Truncated output or stale patch

- **WHEN** a helper returns oversized or malformed data or the workspace changes after review
- **THEN** the result cannot authorize application or establish acceptance of the current workspace

#### Scenario: Isolation bypass through ordinary options

- **WHEN** a planned helper requests an explicit remote target, additional tools, implicit workspace context or a writable session
- **THEN** admission fails without an unrestricted fallback

### Requirement: Compatible and bounded visibility

Clients SHALL distinguish preview, planned and actual execution using compact optional summaries. Existing clients MUST receive decodable events, respect access limits and require no new polling.

#### Scenario: Older client on a new server

- **WHEN** a new outcome lacks a legacy reason literal
- **THEN** the legacy routing fields remain decodable and unsupported detail is omitted

#### Scenario: Reconnect after duplicate delivery

- **WHEN** a client hydrates a snapshot and receives the same completion event again
- **THEN** it displays one outcome without duplicating charges or exposing task content in the summary

#### Scenario: Mixed rollout

- **WHEN** managed review is enabled but no eligible isolated helper remains
- **THEN** the turn uses Single without also injecting legacy review guidance, while independent lead recovery retains its own capability gate
