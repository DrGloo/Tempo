// Pure builders for transcript entries. Entries are addressed by id, never by position.
import {
  type OrchestrationV2Subagent,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2TurnItem,
} from "@drgloo/contracts/orchestrationV2";

import {
  formatSubagentUpdate,
  formatTurnItemActivity,
  makeAnsiPalette,
} from "../codeFormatting.ts";
import type { TuiTranscriptEntry } from "./layout.ts";

const plain = makeAnsiPalette(false);

export function upsertEntry(entries: Array<TuiTranscriptEntry>, entry: TuiTranscriptEntry): void {
  const index = entries.findLastIndex((existing) => existing.id === entry.id);
  if (index === -1) entries.push(entry);
  else entries[index] = { ...entries[index], ...entry };
}

export function messageEntry(
  id: string,
  role: "user" | "assistant",
  text: string,
  modelLabel: string,
): TuiTranscriptEntry {
  return role === "assistant"
    ? { id, kind: "assistant", text, header: modelLabel }
    : { id, kind: "user", text };
}

/** The entry for a non-message turn item, or undefined when it shows nothing. */
export function activityEntry(item: OrchestrationV2TurnItem): TuiTranscriptEntry | undefined {
  if (item.type === "proposed_plan") {
    return item.streaming || item.markdown.trim().length === 0
      ? undefined
      : { id: item.id, kind: "plan", text: item.markdown };
  }
  if (item.type === "error") return { id: item.id, kind: "error", text: item.failure.message };
  const text = formatTurnItemActivity(item, plain)?.trim();
  return text === undefined
    ? undefined
    : { id: item.id, kind: "activity", text, status: item.status };
}

export function subagentEntry(subagent: OrchestrationV2Subagent): TuiTranscriptEntry {
  return {
    id: `sub:${subagent.id}`,
    kind: "activity",
    text: formatSubagentUpdate(subagent, plain).trim(),
    status: subagent.status,
  };
}

export function runModelLabels(runs: OrchestrationV2ThreadProjection["runs"]) {
  return new Map<string, string>(
    runs.map((run) => [run.id, `${run.modelSelection.instanceId}/${run.modelSelection.model}`]),
  );
}

export function entriesFromProjection(
  projection: OrchestrationV2ThreadProjection,
): Array<TuiTranscriptEntry> {
  const { modelSelection } = projection.thread;
  const modelLabel = `${modelSelection.instanceId}/${modelSelection.model}`;
  // A thread can change models between runs, so each reply names the model that wrote it.
  const runLabels = runModelLabels(projection.runs);
  const labelFor = (runId: string | null) =>
    (runId === null ? undefined : runLabels.get(runId)) ?? modelLabel;
  if (projection.visibleTurnItems.length === 0) {
    return projection.messages.flatMap((message) =>
      message.role === "user" || message.role === "assistant"
        ? [messageEntry(message.id, message.role, message.text, labelFor(message.runId))]
        : [],
    );
  }
  return projection.visibleTurnItems
    .toSorted((a, b) => a.position - b.position)
    .flatMap(({ item }) => {
      if (item.type === "user_message") {
        return [messageEntry(item.messageId, "user", item.text, modelLabel)];
      }
      if (item.type === "assistant_message") {
        return [messageEntry(item.messageId, "assistant", item.text, labelFor(item.runId))];
      }
      const entry = activityEntry(item);
      return entry === undefined ? [] : [entry];
    });
}
