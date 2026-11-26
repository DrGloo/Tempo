import {
  type AutoRouteResult,
  type ModelRouting,
  type ProjectId,
  type ProviderDriverKind,
  resolveProjectAutoModePolicy,
  type ServerSettingsError,
} from "@drgloo/contracts";
import { autoLeadDemandForPolicy, routeAuto } from "@drgloo/shared/autoRouting";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";

export class AutoRouter extends Context.Service<
  AutoRouter,
  {
    /**
     * Picks the lead model for a thread in Auto from the providers' current snapshots. Reads only
     * what the registry already holds: it never refreshes, enables or authenticates a provider.
     */
    readonly routeLead: (input: {
      readonly projectId: ProjectId;
      readonly modelRouting: ModelRouting;
    }) => Effect.Effect<AutoRouteResult, ServerSettingsError>;
  }
>()("@drgloo/tempo/orchestration-v2/AutoRouter") {}

const make = Effect.gen(function* () {
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const providerAdapters = yield* ProviderAdapterRegistry.ProviderAdapterRegistryV2;

  const routeLead: AutoRouter["Service"]["routeLead"] = Effect.fn("AutoRouter.routeLead")(
    function* (input) {
      const settings = yield* serverSettings.getSettings;
      const providers = yield* providerRegistry.getProviders;
      const adapterInstances = new Set(yield* providerAdapters.list());
      const supportedAdapterDrivers = new Set<ProviderDriverKind>(
        providers
          .filter((provider) => adapterInstances.has(provider.instanceId))
          .map((provider) => provider.driver),
      );
      const policy =
        input.modelRouting.policy ?? resolveProjectAutoModePolicy(settings, input.projectId);
      return routeAuto({
        providers,
        settings,
        projectId: input.projectId,
        now: yield* Clock.currentTimeMillis,
        role: "lead",
        demand: autoLeadDemandForPolicy(policy),
        policy,
        supportedAdapterDrivers,
      });
    },
  );

  return AutoRouter.of({ routeLead });
});

export const layer = Layer.effect(AutoRouter, make);
