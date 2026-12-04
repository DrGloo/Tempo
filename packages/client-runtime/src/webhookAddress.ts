import type { ScheduledTaskWebhookEndpoint } from "@drgloo/contracts";
import { isLocalLoopbackHost } from "@drgloo/shared/hostClassification";
import { mFallback, msg } from "gt-i18n";
import type { M } from "gt-i18n";
import type { MessageResolver } from "./errors/translatable.ts";

export interface WebhookAddress {
  readonly address: string;
  readonly copyable: boolean;
  readonly note: string | null;
}

export function webhookAddress(
  endpoint: ScheduledTaskWebhookEndpoint,
  httpBaseUrl: string | null,
  resolve: MessageResolver = mFallback,
): WebhookAddress {
  if (endpoint.url !== null) {
    return { address: endpoint.url, copyable: true, note: null };
  }
  if (httpBaseUrl === null) {
    return {
      address: endpoint.path,
      copyable: false,
      note: resolve(msg("Link this environment to Tempo Connect for a public URL.")),
    };
  }
  const url = new URL(endpoint.path, httpBaseUrl);
  return {
    address: url.href,
    copyable: true,
    note: isLocalLoopbackHost(url.hostname)
      ? resolve(
          msg("Only this computer can call this address. Link Tempo Connect for a public URL."),
        )
      : resolve(
          msg(
            "Works wherever this environment's address is reachable, for example over Tailscale or your own proxy. Link Tempo Connect for a public URL.",
          ),
        ),
  };
}
