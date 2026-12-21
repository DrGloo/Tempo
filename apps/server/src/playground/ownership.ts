import * as Context from "effect/Context";

export const PlaygroundDispatch = Context.Reference<string | null>("tempo/PlaygroundDispatch", {
  defaultValue: () => null,
});

const reserved = new Set([
  "thread.workspace.move",
  "thread.create",
  "thread.archive",
  "thread.delete",
  "thread.metadata.update",
  "thread.project.adopt-folder",
  "thread.runtime-mode.set",
  "thread.interaction-mode.set",
  "thread.model-selection.set",
  "thread.model-routing.set",
  "thread.tool-overrides.set",
  "message.dispatch",
  "queued-run.start",
  "queue.resume",
  "delegated_task.request",
  "checkpoint.rollback",
  "provider.switch",
  "thread.merge_back",
  "thread.fork",
  "thread.pull-request.watch",
  "thread.guest-share.open",
  "prepared-run.retry",
]);
export function needsPlaygroundDispatch(threadId: string, command: string) {
  return threadId.startsWith("playground:") && reserved.has(command);
}
