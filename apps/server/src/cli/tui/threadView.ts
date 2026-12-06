// What the TUI shows of the followed thread: transcript, active runs, and pending requests.
import { applyOrchestrationV2ProjectionEvent } from "@drgloo/client-runtime/state/orchestration-v2-projection";
import type {
  OrchestrationV2RuntimeRequest,
  OrchestrationV2ThreadProjection,
  OrchestrationV2ThreadStreamItem,
  OrchestrationV2TurnItem,
} from "@drgloo/contracts";

import { applyDeltaFrame, isTerminalRunStatus, type FrameSignal } from "../codeSession.ts";
import type { TuiTranscriptEntry } from "./layout.ts";
import { nextRequest, type QuestionDraft } from "./requests.ts";
import {
  activityEntry,
  entriesFromProjection,
  messageEntry,
  subagentEntry,
  upsertEntry,
} from "./transcript.ts";

export interface FrameOutcome {
  readonly signal: FrameSignal;
  readonly changed: boolean;
  readonly finishedRun?: boolean;
  readonly agentsChanged?: boolean;
}

const unchanged: FrameOutcome = { signal: "continue", changed: false };
const changed: FrameOutcome = { signal: "continue", changed: true };

export function createThreadView(now: () => number) {
  let entries: Array<TuiTranscriptEntry> = [];
  let statusLabel = "Ready";
  let runStartedAt = 0;
  let toolCount = 0;
  let editCount = 0;
  let notices = 0;
  const activeRunIds = new Set<string>();
  // Queued runs wait their turn: not active, and their messages are not in the transcript yet.
  const queuedRuns = new Map<string, string>();
  let projection: OrchestrationV2ThreadProjection | undefined;
  const streamTexts = new Map<string, string>();
  const turnItemsByRequestId = new Map<string, OrchestrationV2TurnItem>();
  const pending = new Map<string, OrchestrationV2RuntimeRequest>();
  const dismissed = new Set<string>();
  const responding = new Set<string>();
  const questionDrafts = new Map<string, QuestionDraft>();

  const append = (kind: "system" | "error", text: string) => {
    notices += 1;
    entries.push({ id: `${kind}:${notices}`, kind, text });
  };

  const forgetRequest = (requestId: string) => {
    pending.delete(requestId);
    dismissed.delete(requestId);
    responding.delete(requestId);
    questionDrafts.delete(requestId);
  };

  const trackRequest = (request: OrchestrationV2RuntimeRequest) => {
    if (request.status === "pending") pending.set(request.id, request);
    else forgetRequest(request.id);
  };

  const trackTurnItem = (item: OrchestrationV2TurnItem) => {
    if (item.type === "approval_request" || item.type === "user_input_request") {
      turnItemsByRequestId.set(item.requestId, item);
    }
    if (item.type === "proposed_plan") streamTexts.set(item.id, item.markdown);
  };

  const load = (next: OrchestrationV2ThreadProjection) => {
    projection = next;
    entries = entriesFromProjection(next);
    streamTexts.clear();
    for (const message of projection.messages) streamTexts.set(message.id, message.text);
    turnItemsByRequestId.clear();
    for (const item of projection.turnItems) trackTurnItem(item);
    pending.clear();
    for (const request of projection.runtimeRequests) trackRequest(request);
    activeRunIds.clear();
    queuedRuns.clear();
    for (const run of projection.runs) {
      if (run.status === "queued") queuedRuns.set(run.id, run.userMessageId);
      else if (!isTerminalRunStatus(run.status)) activeRunIds.add(run.id);
    }
    statusLabel = activeRunIds.size > 0 ? "Working…" : "Ready";
  };

  const startRun = () => {
    runStartedAt = now();
    toolCount = 0;
    editCount = 0;
    statusLabel = "Thinking…";
  };

  const finishRun = (status: string) => {
    if (status === "failed") return append("error", "Run failed.");
    if (status !== "completed") return append("system", `Run ${status}.`);
    const index = entries.findLastIndex((entry) => entry.kind === "assistant");
    const last = entries[index];
    if (last === undefined || runStartedAt === 0) return;
    const parts = [`✓ ${((now() - runStartedAt) / 1000).toFixed(1)}s`];
    if (toolCount > 0) parts.push(`${toolCount} tools`);
    if (editCount > 0) parts.push(`${editCount} edits`);
    entries[index] = { ...last, footer: parts.join(" · ") };
  };

  const applyTurnItem = (item: OrchestrationV2TurnItem) => {
    trackTurnItem(item);
    if (item.type === "assistant_message" || item.type === "user_message") return;
    if (item.type === "file_change") {
      editCount += 1;
      toolCount += 1;
      statusLabel = `Editing ${item.fileName}…`;
    } else if (item.type === "command_execution") {
      toolCount += 1;
      statusLabel = "Running command…";
    } else if (item.type === "dynamic_tool") {
      toolCount += 1;
      statusLabel = `Running ${item.toolName ?? "tool"}…`;
    } else if (item.type === "subagent") {
      statusLabel = `Delegating to ${item.providerInstanceId}…`;
    } else if (item.type === "reasoning") {
      statusLabel = "Thinking…";
    }
    const entry = activityEntry(item);
    if (entry !== undefined) upsertEntry(entries, entry);
  };

  const apply = (frame: OrchestrationV2ThreadStreamItem, modelLabel: string): FrameOutcome => {
    if (frame.kind === "snapshot") {
      load(frame.projection);
      return changed;
    }
    if (frame.kind === "text-delta") {
      const delta = applyDeltaFrame(streamTexts, frame);
      if (delta === undefined) return unchanged;
      if (delta.result.kind === "gap") return { signal: "resync", changed: false };
      const text = streamTexts.get(delta.id) ?? "";
      if (delta.target === "message") {
        upsertEntry(entries, messageEntry(delta.id, "assistant", text, modelLabel));
      } else if (delta.done) {
        upsertEntry(entries, { id: delta.id, kind: "plan", text });
      } else {
        return unchanged;
      }
      return changed;
    }
    if (frame.kind !== "event") return unchanged;
    const { event } = frame;
    if (projection !== undefined) {
      projection = applyOrchestrationV2ProjectionEvent(projection, event) ?? projection;
    }
    switch (event.type) {
      case "run.created":
      case "run.updated": {
        const run = event.payload;
        if (run.status === "queued") {
          queuedRuns.set(run.id, run.userMessageId);
          return changed;
        }
        const queuedMessageId = queuedRuns.get(run.id);
        if (queuedMessageId !== undefined) {
          queuedRuns.delete(run.id);
          // Its turn begins now, so its message belongs after everything said while it waited.
          const index = entries.findIndex((entry) => entry.id === queuedMessageId);
          if (index !== -1) {
            const [entry] = entries.splice(index, 1);
            if (run.status !== "cancelled") entries.push(entry!);
          }
        }
        if (isTerminalRunStatus(run.status)) {
          if (!activeRunIds.delete(run.id)) {
            return queuedMessageId === undefined ? unchanged : changed;
          }
          finishRun(run.status);
          return { signal: "continue", changed: true, finishedRun: true };
        }
        if (!activeRunIds.has(run.id)) {
          activeRunIds.add(run.id);
          startRun();
        }
        return changed;
      }
      case "message.updated": {
        const message = event.payload;
        if (message.role !== "user" && message.role !== "assistant") return unchanged;
        streamTexts.set(message.id, message.text);
        upsertEntry(entries, messageEntry(message.id, message.role, message.text, modelLabel));
        return changed;
      }
      case "turn-item.updated":
        applyTurnItem(event.payload);
        return changed;
      case "subagent.updated":
        upsertEntry(entries, subagentEntry(event.payload));
        return { signal: "continue", changed: true, agentsChanged: true };
      case "thread.metadata-updated":
        return changed;
      case "runtime-request.updated":
        trackRequest(event.payload);
        return changed;
      default:
        return unchanged;
    }
  };

  return {
    apply,
    append,
    startRun,
    load,
    get projection(): OrchestrationV2ThreadProjection | undefined {
      return projection;
    },
    get entries(): Array<TuiTranscriptEntry> {
      return entries;
    },
    /** The transcript without messages still waiting in the queue. */
    visibleEntries: (): ReadonlyArray<TuiTranscriptEntry> => {
      if (queuedRuns.size === 0) return entries;
      const waiting = new Set(queuedRuns.values());
      return entries.filter((entry) => !waiting.has(entry.id));
    },
    get statusLabel(): string {
      return statusLabel;
    },
    set statusLabel(label: string) {
      statusLabel = label;
    },
    hasActiveRun: () => activeRunIds.size > 0,
    /** Replaces the transcript without touching run or request state, e.g. `/clear`. */
    setEntries: (next: Array<TuiTranscriptEntry>) => {
      entries = next;
    },
    /** Drops live state before following another thread, or after losing the stream. */
    resetLive: () => {
      projection = undefined;
      queuedRuns.clear();
      activeRunIds.clear();
      pending.clear();
      dismissed.clear();
      responding.clear();
      questionDrafts.clear();
    },
    request: () =>
      nextRequest(pending, turnItemsByRequestId, new Set([...dismissed, ...responding])),
    requestItem: (requestId: string) => turnItemsByRequestId.get(requestId),
    hasPendingRequest: () => pending.size > 0,
    questionDrafts,
    dismiss: (requestId: string) => {
      dismissed.add(requestId);
    },
    reopenDismissed: () => {
      dismissed.clear();
    },
    markResponding: (requestId: string) => {
      responding.add(requestId);
    },
    responseFailed: (requestId: string) => {
      responding.delete(requestId);
    },
    responded: forgetRequest,
  };
}
