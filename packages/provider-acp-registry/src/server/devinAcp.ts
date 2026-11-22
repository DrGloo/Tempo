import * as Schema from "effect/Schema";
import type * as AcpSchema from "effect-acp/compat";
import * as AcpErrors from "effect-acp/errors";
import type { AcpToolCallState } from "@drgloo/provider-acp/server/runtimeModel";
import type { AcpAdapterV2SubagentUpdate } from "@drgloo/provider-acp/server/adapter";

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function normalizeDevinSessionUpdate(
  notification: AcpSchema.SessionNotification,
): AcpSchema.SessionNotification {
  const update = notification.update;
  const meta = record("_meta" in update ? update._meta : undefined);
  const parentAgentId = record(meta?.["cognition.ai/subagent_context"])?.parentAgentId;
  const routed =
    typeof parentAgentId === "string" && parentAgentId !== "root"
      ? { ...notification, sessionId: parentAgentId }
      : notification;
  const messageId = meta?.["cognition.ai/streamingMessageId"];
  if (
    (update.sessionUpdate === "agent_message_chunk" ||
      update.sessionUpdate === "agent_thought_chunk") &&
    typeof messageId === "string"
  ) {
    return { ...routed, update: { ...update, messageId } };
  }
  return routed;
}

export function normalizeDevinToolCall(tool: AcpToolCallState): AcpToolCallState {
  const name = record(tool.data.meta)?.["cognition.ai/inferenceToolName"];
  return typeof name === "string" && (!tool.title || tool.title === "Tool")
    ? { ...tool, title: name }
    : tool;
}

export function extractDevinSubagentUpdate(
  tool: AcpToolCallState,
): AcpAdapterV2SubagentUpdate | undefined {
  const meta = record(tool.data.meta);
  const completed = record(meta?.["cognition.ai/subagent_completed"]);
  const started = record(meta?.["cognition.ai/subagent_started"]);
  const data = completed ?? started;
  if (typeof data?.agentId !== "string") return undefined;
  return {
    nativeTaskId: data.agentId,
    childSessionId: data.agentId,
    prompt: typeof started?.task === "string" ? started.task : "",
    title: typeof started?.title === "string" ? started.title : null,
    model: typeof started?.model === "string" ? started.model : null,
    status: completed ? (completed.success === false ? "failed" : "completed") : "running",
    result: typeof completed?.summary === "string" ? completed.summary : null,
  };
}

<<<<<<< tempo
// Devin marks project, global and bypass grants allow_always too, in no promised order;
// Tempo answers "this session" only with the option Devin scopes to the session.
function isDevinSessionScopedOrSingleUse(option: AcpSchema.PermissionOption): boolean {
  return option.kind !== "allow_always" || option.optionId.trim() === "allow_session";
}

// Devin's plan exit offers several allow_once options in no promised order; Tempo never answers with bypass.
export function devinAnswerablePermissionOptions(
  request: AcpSchema.RequestPermissionRequest,
): ReadonlyArray<AcpSchema.PermissionOption> {
  return request.options.filter(
    (option) => option.optionId.trim() !== "plan_bypass" && isDevinSessionScopedOrSingleUse(option),
  );
}

const isAcpRequestError = Schema.is(AcpErrors.AcpRequestError);

/** Devin marks a rejected `session/prompt` it can carry on after (provider overload, dropped stream). */
export function isDevinRetryablePromptError(error: unknown): boolean {
  if (!isAcpRequestError(error)) return false;
  const data = record(error.data);
  return (
    data?.["cognition.ai/retryable"] === true ||
    record(data?._meta)?.["cognition.ai/retryable"] === true
  );
=======
// Devin's plan exit offers several allow_once options in no promised order, and it marks project,
// global and bypass grants allow_always too. Tempo answers only with options scoped to this session.
export function devinAnswerablePermissionOptions(
  request: AcpSchema.RequestPermissionRequest,
): ReadonlyArray<AcpSchema.PermissionOption> {
  return request.options.filter((option) => {
    const optionId = option.optionId.trim();
    return (
      optionId !== "plan_bypass" && (option.kind !== "allow_always" || optionId === "allow_session")
    );
  });
>>>>>>> upstream
}
