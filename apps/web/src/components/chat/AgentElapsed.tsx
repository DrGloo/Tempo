import { toServerClock } from "@drgloo/client-runtime/clock";
import {
  workflowMemberCachedLabel,
  type RuntimeSubagent,
} from "@drgloo/client-runtime/state/subagentRuntime";
import type { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { isOrchestrationV2WorkActive } from "@drgloo/contracts/orchestrationV2";
import { deriveSubagentElapsedMs } from "@drgloo/shared/orchestrationTiming";
import { msg } from "gt-react";
import { useMessages } from "~/i18n/messages";
import type { MessageResolver } from "~/i18n/messages";
import { tickTextContent } from "~/lib/tickTextContent";

function formatElapsedSeconds(totalSeconds: number, resolve: MessageResolver): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) {
    return resolve(msg("{seconds}s", { seconds, $context: "elapsed time, seconds" }));
  }
  const hours = Math.floor(minutes / 60);
  if (hours === 0) {
    return resolve(
      msg("{minutes}m {seconds}s", {
        minutes,
        seconds: String(seconds % 60).padStart(2, "0"),
        $context: "elapsed time, minutes and seconds",
      }),
    );
  }
  return resolve(
    msg("{hours}h {minutes}m", {
      hours,
      minutes: String(minutes % 60).padStart(2, "0"),
      $context: "elapsed time, hours and minutes",
    }),
  );
}

function formatCompactElapsedSeconds(totalSeconds: number, resolve: MessageResolver): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  if (seconds < 60)
    return resolve(msg("{seconds}s", { seconds, $context: "elapsed time, seconds" }));
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60)
    return resolve(msg("{minutes}m", { minutes, $context: "elapsed time, minutes" }));
  if (minutes >= 600) {
    return resolve(
      msg("{hours}h", { hours: Math.floor(minutes / 60), $context: "elapsed time, hours" }),
    );
  }
  return formatElapsedSeconds(seconds, resolve);
}

type Timing = Pick<RuntimeSubagent, "status" | "startedAt" | "completedAt">;

export function BackgroundWorkStatus({
  environmentId,
  label,
  timing,
}: {
  environmentId: EnvironmentId;
  label: string;
  timing: Timing | null;
}) {
  const running = timing?.status === "running" && timing.startedAt;
  return (
    <span className="ms-auto flex shrink-0 items-baseline gap-2 text-xs text-muted-foreground">
      {running ? null : label}
      {timing?.startedAt ? (
        <span className="min-w-14 text-right">
          <AgentElapsed environmentId={environmentId} agent={timing} />
        </span>
      ) : null}
    </span>
  );
}

export function AgentElapsed({
  environmentId,
  agent,
  compact = false,
}: {
  environmentId: EnvironmentId;
  agent: Timing;
  compact?: boolean;
}) {
  const m = useMessages();
  const format = compact ? formatCompactElapsedSeconds : formatElapsedSeconds;
  const live = isOrchestrationV2WorkActive(agent.status);
  const { status, startedAt, completedAt } = agent;
  if (deriveSubagentElapsedMs(agent, 0) === null) {
    return null;
  }
  return (
    <span
      ref={tickTextContent((nowMs) => {
        const elapsedMs = deriveSubagentElapsedMs(
          { status, startedAt, completedAt },
          toServerClock(environmentId, nowMs),
        );
        return elapsedMs === null ? "" : format(elapsedMs / 1000, m);
      }, live)}
      className="tabular-nums"
    />
  );
}

/** A workflow member's duration, or that a resumed run reused its answer instead of running it. */
export function WorkflowMemberElapsed({
  environmentId,
  member,
  compact = false,
}: {
  environmentId: EnvironmentId;
  member: Pick<RuntimeSubagent, "status" | "startedAt" | "completedAt" | "cached">;
  compact?: boolean;
}) {
  const m = useMessages();
  return member.cached ? (
    <span>{workflowMemberCachedLabel(m)}</span>
  ) : (
    <AgentElapsed environmentId={environmentId} agent={member} compact={compact} />
  );
}
