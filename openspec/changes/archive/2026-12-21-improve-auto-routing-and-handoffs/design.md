## Context

The server infers demand before ranking. Short inspection and question shortcuts can conflict with debugging dimensions. A demand change also drops the parent score bonus. History selection currently treats “continue” like a new task.

## Goals / Non-Goals

Align diagnosis with model choice, avoid unnecessary transfers and retain the latest task under pressure. Keep dispatch, controls, review budgets, adapter eligibility and prompt framing unchanged.

## Decisions

- Check strong investigation signals before shortcuts. Keep simple location questions cheap even when they name a sensitive topic. Use local rules to avoid a classifier round trip.
- Break equal capability and policy scores using the verified incumbent instance before provider defaults or catalog order. A fixed score bonus could displace a better choice. Apply the same comparison when explaining a default-model tie.
- For bare continuations, reserve the most recent substantive instruction before the continuation and assistant reply. Reuse the existing intact-item budget and chronological output. Summarization would add latency and could change meaning.

## Risks / Trade-offs

- English phrasing is incomplete. Limit continuation detection to entire messages and preserve unmatched instructions.
- Tight budgets can still omit large requests. Keep omission accounting and fall through to smaller items.
- Staying on an instance cannot guarantee native session reuse. Existing adapter checks still control transfer.

## Benchmark follow-up

Use the last planned demand and dimensions already supplied by the server. A direct action referring to that work has a standard floor and keeps deep demand. New tasks, attachments and explicit demands retain their own routing paths. No extra history query is needed.

Prioritize the specific instruction and last answer, then decision, outstanding work and verification records before generic progress. Preserve existing item identity, history order, omission markers and byte accounting. This can displace lower-priority messages. Recognition of headings and task wording is heuristic, primarily in English.

Use repeatable synthetic tasks for opt-in provider comparisons. The live grader checks exact answers and records CLI duration and reported usage. Private history stays local and is never an eval fixture.

## Oversized history and multilingual demand

Recognize lookup, implementation and diagnostic wording locally, independently of display language. Unknown wording still falls back to prior demand or policy. Catalogs without strength profiles use tier scoring directly.

Keep partial quotations separate from delivered item IDs through both preparation and delivery. Limit sampling to the beginning, middle and end of the task and latest reply. Quote the text with its original role and recovery ID. Reserve space for other evidence and recheck encoded size at delivery. An excerpt can miss an important detail and is never counted as an intact record. Older readers may ignore the optional excerpts field.
