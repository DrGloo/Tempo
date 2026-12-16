import type { EnvironmentThreadShell } from "./models.ts";
import { resolveThreadListStatus } from "./threadStatus.ts";

/** What one thread is doing, for Scout and the chat pet. */
export function classifyThreadActivity(
  thread: EnvironmentThreadShell,
): "attention" | "working" | "waiting" | null {
  const status = resolveThreadListStatus(thread);
  if (status === "input" || status === "approval" || status === "request") return "attention";
  if (
    thread.blockedOnThreadWait ||
    thread.runtime?.status === "waiting" ||
    (status === "waiting" && thread.pendingBackgroundTasks.length > 0)
  )
    return "waiting";
  return status === "working" || status === "preparing" ? "working" : null;
}
