import { toServerClock } from "@drgloo/client-runtime/clock";
import type { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { type MessageResolver } from "~/i18n/messages";
import { formatWholeSecondsDuration } from "@drgloo/shared/orchestrationTimingCopy";

export function formatWorkingTimerNow(
  startIso: string,
  environmentId: EnvironmentId,
  m: MessageResolver,
): string {
  const startedAtMs = Date.parse(startIso);
  return formatWholeSecondsDuration(toServerClock(environmentId, Date.now()) - startedAtMs, m);
}
