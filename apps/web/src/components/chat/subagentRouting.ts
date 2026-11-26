import {
  describeRoutingDecision,
  type RoutingDecisionSummary,
} from "@drgloo/client-runtime/auto-mode";
import type { RoutingDecision, ServerProvider } from "@drgloo/contracts";

import type { MessageResolver } from "../../i18n/messages";
import { providerClients } from "../settings/providerDriverMeta";

/** The role and one-line reason for an agent Auto routed; null for an agent given an explicit model. */
export function subagentRoutingSummary(
  routing: RoutingDecision | undefined,
  providers: ReadonlyArray<ServerProvider> | undefined,
  resolve: MessageResolver,
): RoutingDecisionSummary | null {
  if (!routing) return null;
  return describeRoutingDecision(
    routing,
    (instanceId) => {
      const provider = providers?.find((entry) => entry.instanceId === instanceId);
      return (
        provider?.displayName?.trim() ||
        (provider ? providerClients.get(provider.driver)?.label : undefined) ||
        instanceId
      );
    },
    resolve,
  );
}
