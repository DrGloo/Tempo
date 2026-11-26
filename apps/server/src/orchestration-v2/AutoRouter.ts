import {
  type AutoRouteExclude,
  type AutoRouteResult,
  type AutoRoutingDemand,
  type AutoRoutingFilterReason,
  type AutoRoutingRole,
  type ModelRouting,
  type ProjectId,
  type ProviderInstanceId,
  type ProviderInteractionMode,
  resolveProjectAutoModePolicy,
  type RuntimeMode,
  type ServerProvider,
  type ServerSettingsError,
} from "@drgloo/contracts";
import {
  autoLeadDemandForPolicy,
  autoRoutingStaleUsageMs,
  routeAuto,
} from "@drgloo/shared/autoRouting";
import { resolveServerBackgroundActivitySettings } from "@drgloo/shared/backgroundActivitySettings";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { withWorkspaceModels } from "../provider/workspaceModels.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";

// Statuses a probe can change. A provider awaiting its first check reads as not installed.
const RECHECKED_FILTER_REASONS: ReadonlySet<AutoRoutingFilterReason> = new Set([
  "not_installed",
  "unauthenticated",
  "error",
  "unavailable",
]);

export interface AutoRouteRequest {
  readonly projectId: ProjectId;
  /** The folder the run works in; its workspace snapshot's models replace the machine's. */
  readonly cwd: string | undefined;
  readonly role: AutoRoutingRole;
  /** Absent for a lead, which takes its policy's lead demand. */
  readonly demand?: AutoRoutingDemand | undefined;
  /** The thread's own routing; its policy wins over the project's and the server's. */
  readonly modelRouting?: ModelRouting | null | undefined;
  readonly runtimeMode: RuntimeMode;
  readonly requireRuntimeMode?: boolean | undefined;
  readonly interactionMode: ProviderInteractionMode;
  readonly parentProviderInstanceId?: ProviderInstanceId | undefined;
  readonly exclude?: AutoRouteExclude | undefined;
  /** Snapshots to route against instead of the registry's current ones, e.g. right after a re-probe. */
  readonly providers?: ReadonlyArray<ServerProvider> | undefined;
}

export class AutoRouter extends Context.Service<
  AutoRouter,
  {
    /**
     * Routes one Auto run from the providers' current snapshots, supplying every input only the
     * server knows. A blocked route re-checks once the instances filtered for their status and
     * routes again; it never enables or authenticates a provider.
     */
    readonly route: (
      input: AutoRouteRequest,
    ) => Effect.Effect<AutoRouteResult, ServerSettingsError>;
  }
>()("@drgloo/tempo/orchestration-v2/AutoRouter") {}

const make = Effect.gen(function* () {
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const providerAdapters = yield* ProviderAdapterRegistry.ProviderAdapterRegistryV2;

  const routeOnce = Effect.fn("AutoRouter.routeOnce")(function* (input: AutoRouteRequest) {
    const settings = yield* serverSettings.getSettings;
    const providers = input.providers ?? (yield* providerRegistry.getProviders);
    const policy =
      input.modelRouting?.policy ?? resolveProjectAutoModePolicy(settings, input.projectId);
    return routeAuto({
      providers: withWorkspaceModels(providers, input.cwd),
      settings,
      projectId: input.projectId,
      now: yield* Clock.currentTimeMillis,
      role: input.role,
      demand: input.demand ?? autoLeadDemandForPolicy(policy),
      policy,
      parentProviderInstanceId: input.parentProviderInstanceId,
      exclude: input.exclude,
      supportedAdapterInstanceIds: new Set(yield* providerAdapters.list()),
      runtimeMode: input.runtimeMode,
      requireRuntimeMode: input.requireRuntimeMode,
      interactionMode: input.interactionMode,
      staleAfterMs: autoRoutingStaleUsageMs(
        resolveServerBackgroundActivitySettings(settings).providerHealthRefreshInterval,
      ),
    });
  });

  const route: AutoRouter["Service"]["route"] = Effect.fn("AutoRouter.route")(function* (input) {
    const routed = yield* routeOnce(input);
    if (routed.status === "selected" || input.providers !== undefined) {
      return routed;
    }
    const recheckInstanceIds = [
      ...new Set(
        routed.filtered
          .filter((entry) => RECHECKED_FILTER_REASONS.has(entry.reason))
          .map((entry) => entry.providerInstanceId),
      ),
    ];
    if (recheckInstanceIds.length === 0) return routed;
    yield* Effect.forEach(
      recheckInstanceIds,
      (instanceId) => providerRegistry.refreshInstance(instanceId),
      { concurrency: "unbounded", discard: true },
    );
    return yield* routeOnce(input);
  });

  return AutoRouter.of({ route });
});

export const layer = Layer.effect(AutoRouter, make);
