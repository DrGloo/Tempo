import { type AutoRouteBlockedResult } from "@drgloo/contracts/autoRouting";
import { type ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type ServerProvider } from "@drgloo/contracts/server";
import {
  AUTO_ROUTING_FILTER_REASON_COPY,
  AUTO_ROUTING_REASON_COPY,
} from "@drgloo/shared/autoRoutingCopy";
import { msg } from "gt-react";
import { RouteIcon } from "lucide-react";

import { m, type MessageResolver, useMessages } from "../../i18n/messages";
import { providerClients } from "../settings/providerDriverMeta";
import { Button } from "../ui/button";
import { ComposerBanner } from "./ComposerBanner";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";

interface AutoRoutingBlockedProviderRow {
  readonly instanceId: ProviderInstanceId;
  readonly name: string;
  readonly reasons: ReadonlyArray<string>;
}

/** One row per provider instance, each naming every distinct reason its candidates were dropped. */
function autoRoutingBlockedProviderRows(
  blocked: AutoRouteBlockedResult,
  providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "displayName" | "driver">>,
  resolve: MessageResolver,
): ReadonlyArray<AutoRoutingBlockedProviderRow> {
  const rows = new Map<ProviderInstanceId, { name: string; reasons: Set<string> }>();
  for (const candidate of blocked.filtered) {
    let row = rows.get(candidate.providerInstanceId);
    if (!row) {
      const provider = providers.find((entry) => entry.instanceId === candidate.providerInstanceId);
      row = {
        name:
          provider?.displayName?.trim() ||
          providerClients.get(candidate.driver)?.label ||
          String(candidate.driver),
        reasons: new Set(),
      };
      rows.set(candidate.providerInstanceId, row);
    }
    row.reasons.add(resolve(AUTO_ROUTING_FILTER_REASON_COPY[candidate.reason]));
  }
  return [...rows].map(([instanceId, row]) => ({
    instanceId,
    name: row.name,
    reasons: [...row.reasons],
  }));
}

function autoRoutingBlockedReason(blocked: AutoRouteBlockedResult, resolve: MessageResolver) {
  const [reason] = blocked.reasons;
  return reason
    ? resolve(AUTO_ROUTING_REASON_COPY[reason])
    : resolve(msg("No model is currently usable"));
}

export function autoRoutingBlockedBannerItem(
  {
    blocked,
    providers,
    onChooseModel,
    onOpenProviderSettings,
    onDismiss,
  }: {
    readonly blocked: AutoRouteBlockedResult;
    readonly providers: ReadonlyArray<
      Pick<ServerProvider, "instanceId" | "displayName" | "driver">
    >;
    /** Opens the model picker; picking a model there leaves Auto. */
    readonly onChooseModel: () => void;
    readonly onOpenProviderSettings: (instanceId: ProviderInstanceId) => void;
    readonly onDismiss: () => void;
  },
  resolve: MessageResolver = m,
): ComposerBannerStackItem {
  const rows = autoRoutingBlockedProviderRows(blocked, providers, resolve);
  const [firstRow] = rows;
  return {
    id: "auto-routing-blocked",
    variant: "warning",
    icon: <RouteIcon />,
    title: resolve(msg("Auto could not pick a model")),
    description: autoRoutingBlockedReason(blocked, resolve),
    actions: (
      <>
        <Button size="xs" variant="ghost" onClick={onChooseModel}>
          {resolve(msg("Choose a model"))}
        </Button>
        {firstRow ? (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => onOpenProviderSettings(firstRow.instanceId)}
          >
            {resolve(msg("Provider settings"))}
          </Button>
        ) : null}
      </>
    ),
    dismissLabel: resolve(msg("Dismiss Auto notice")),
    onDismiss,
    ...(rows.length > 0
      ? {
          children: (
            <ComposerBanner.Body className="pt-1 pb-1.5 pe-2">
              <AutoRoutingBlockedProviderList rows={rows} />
            </ComposerBanner.Body>
          ),
        }
      : {}),
  };
}

function AutoRoutingBlockedProviderList(props: {
  readonly rows: ReadonlyArray<AutoRoutingBlockedProviderRow>;
}) {
  return (
    <ul data-auto-routing-blocked-reasons className="grid gap-0.5 text-xs">
      {props.rows.map((row) => (
        <li key={row.instanceId} className="flex min-w-0 gap-1.5">
          <span className="shrink-0 font-medium text-foreground">{row.name}</span>
          <span className="min-w-0 truncate text-muted-foreground">{row.reasons.join(" · ")}</span>
        </li>
      ))}
    </ul>
  );
}

/** Why Auto found no model, with one row per provider it could not use. */
export function AutoRoutingBlockedSummary(props: {
  readonly blocked: AutoRouteBlockedResult;
  readonly providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "displayName" | "driver">>;
}) {
  const messages = useMessages();
  const rows = autoRoutingBlockedProviderRows(props.blocked, props.providers, messages);
  return (
    <div data-auto-routing-blocked className="grid gap-0.5">
      <span className="text-destructive">{autoRoutingBlockedReason(props.blocked, messages)}</span>
      {rows.length > 0 ? <AutoRoutingBlockedProviderList rows={rows} /> : null}
    </div>
  );
}
