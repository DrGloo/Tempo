import type { TerminalSummary } from "@drgloo/contracts";
import { msg } from "gt-i18n";

import type { MessageResolver } from "./messageResolver.ts";
import { bridgeResolver } from "./resolveMarked.ts";
import { getTerminalLabel as getServerTerminalLabel, terminalNumber } from "./terminalLabels.ts";

/** @public */
export function getTerminalLabel(
  terminalId: string,
  resolve: MessageResolver = bridgeResolver(),
): string {
  resolve = bridgeResolver(resolve);
  const numericSuffix = terminalNumber(terminalId);
  return numericSuffix ? resolve(msg`Terminal ${{ number: numericSuffix }}`) : terminalId;
}

/**
 * The server sends the running process name, or its English idle default, which is shown translated.
 * @public
 */
export function resolveTerminalSessionLabel(
  terminalId: string,
  summary: Pick<TerminalSummary, "label" | "hasRunningSubprocess"> | null | undefined,
  resolve: MessageResolver = bridgeResolver(),
): string {
  resolve = bridgeResolver(resolve);
  const trimmed = summary?.label.trim();
  const isIdleDefault =
    !summary?.hasRunningSubprocess && trimmed === getServerTerminalLabel(terminalId);
  return trimmed && !isIdleDefault ? trimmed : getTerminalLabel(terminalId, resolve);
}
