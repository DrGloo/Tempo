import * as AutoQuota from "./AutoQuota.ts";
import {
  type AutoWorkflow,
  type AutoRouteModelRef,
  type AutoTurnPlan,
  type AutoDimensions,
  type AutoIncumbent,
  type AutoRouteExclude,
  type AutoRouteResult,
  type AutoRoutingDemand,
  type AutoRoutingFilterReason,
  type AutoRoutingRole,
  type ModelRouting,
} from "@drgloo/contracts/autoRouting";
import { type ProjectId } from "@drgloo/contracts/baseSchemas";
import { type OrchestrationV2ProviderTurnTokenUsage } from "@drgloo/contracts/orchestrationV2";
import { type ProviderInstanceId } from "@drgloo/contracts/providerInstance";
import { type ProviderInteractionMode, type RuntimeMode } from "@drgloo/contracts/providerPolicy";
import { type ServerProvider } from "@drgloo/contracts/server";
import { resolveProjectAutoModePolicy, type ServerSettingsError } from "@drgloo/contracts/settings";
import {
  AUTO_ROUTING_SCARCITY_HEADROOM,
  sameAutoModel,
  autoDimensions,
  autoLeadDemandForPolicy,
  autoFollowUpAction,
  autoPromptDemand,
  autoRoutingStaleUsageMs,
  routeAuto,
} from "@drgloo/shared/autoRouting";
import { planAutoReview } from "@drgloo/shared/autoReview";
import { resolveServerBackgroundActivitySettings } from "@drgloo/shared/backgroundActivitySettings";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Layer from "effect/Layer";

import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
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
  readonly prompt?: string | undefined;
  readonly hasAttachments?: boolean | undefined;
  readonly reviewPeer?: AutoRouteModelRef | undefined;
  readonly committed?:
    | { readonly instanceId: ProviderInstanceId; readonly model: string }
    | undefined;
  readonly previousWorkflow?: AutoWorkflow | undefined;
  readonly previousDimensions?: AutoDimensions | undefined;
  readonly incumbent?: Omit<AutoIncumbent, "cache" | "inputTokens"> | undefined;
  readonly usage?: OrchestrationV2ProviderTurnTokenUsage | undefined;
  readonly runningAgents?: number | undefined;
  readonly previousDemand?: AutoRoutingDemand | undefined;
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

export function cacheEvidence(
  usage: AutoRouteRequest["usage"],
  now: number,
): Pick<AutoIncumbent, "cache" | "inputTokens"> {
  if (!usage) return { cache: "unknown" };
  const observed = Date.parse(usage.updatedAt);
  if (!Number.isFinite(observed) || observed > now) return { cache: "unknown" };
  const expires = Date.parse(usage.promptCacheExpiresAt ?? "");
  const valid = Number.isFinite(expires) && expires > observed;
  return {
    inputTokens: usage.inputTokens,
    cache: !valid
      ? "unknown"
      : expires <= now
        ? "expired"
        : (usage.cachedInputTokens ?? 0) > 0
          ? "warm"
          : "unknown",
  };
}

const noDelegation =
  /(?:\b(?:no (?:sub[- ]?agents?|delegation|agents?|(?:automatic |independent |external )?reviews?)|(?:do not|don['’]t) (?:delegate|spawn|(?:run|request|use) (?:an? )?(?:(?:automatic |independent |external )?reviews?|(?:sub[- ]?)?agents?))|single model|sin agentes|sans agents|ohne agenten|sem agentes)\b|不要委派|不要使用子代理|委任しない)/i;

const make = Effect.gen(function* () {
  const quota = yield* AutoQuota.AutoQuota;
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const providerAdapters = yield* ProviderAdapterRegistry.ProviderAdapterRegistryV2;
  const providerInstances = yield* Effect.serviceOption(
    ProviderInstanceRegistry.ProviderInstanceRegistry,
  );

  /** Instances whose adapter declares an isolated text-only review; none when unknown. */
  const isolatedReviewerIds = Effect.gen(function* () {
    if (providerInstances._tag === "None") return new Set<ProviderInstanceId>();
    const instances = yield* providerInstances.value.listInstances;
    return new Set(
      instances
        .filter((instance) => instance.textGeneration.generateAutoReview !== undefined)
        .map((instance) => instance.instanceId),
    );
  });

  const routeOnce = Effect.fn("AutoRouter.routeOnce")(function* (input: AutoRouteRequest) {
    const settings = yield* serverSettings.getSettings;
    const providers = input.providers ?? (yield* providerRegistry.getProviders);
    const policy =
      input.modelRouting?.policy ?? resolveProjectAutoModePolicy(settings, input.projectId);
    const inferred =
      input.prompt === undefined ? undefined : autoPromptDemand(input.prompt, input.hasAttachments);
    const followUp =
      input.role === "lead" &&
      !input.demand &&
      input.previousDemand !== undefined &&
      !input.hasAttachments &&
      autoFollowUpAction(input.prompt ?? "");
    const demand = followUp
      ? input.previousDemand === "deep"
        ? "deep"
        : "standard"
      : (input.demand ?? inferred ?? input.previousDemand ?? autoLeadDemandForPolicy(policy));
    const now = yield* Clock.currentTimeMillis;
    const dimensions = followUp
      ? {
          ...input.previousDimensions,
          ...autoDimensions(input.prompt ?? "", demand, input.role),
        }
      : !inferred && input.previousDimensions
        ? input.previousDimensions
        : autoDimensions(input.prompt ?? "", demand, input.role);
    const workspace = withWorkspaceModels(providers, input.cwd);
    const committed = input.committed;
    const peer = input.reviewPeer;
    const peerModel =
      peer &&
      workspace
        .find((p) => p.instanceId === peer.providerInstanceId)
        ?.models.find((m) => m.slug === peer.model);
    const exclude =
      peer && input.role === "review"
        ? {
            ...input.exclude,
            models: [
              ...(input.exclude?.models ?? []),
              ...workspace.flatMap((provider) =>
                provider.models
                  .filter((model) => sameAutoModel(model, peerModel ?? { slug: peer.model }))
                  .map((model) => ({ providerInstanceId: provider.instanceId, model: model.slug })),
              ),
            ],
          }
        : input.exclude;
    const request = {
      exhaustedModels: quota.active(now),
      dimensions,
      requiresTools: dimensions.tools !== undefined,
      requireIndependentReview: peer !== undefined,
      incumbent: input.incumbent && { ...input.incumbent, ...cacheEvidence(input.usage, now) },
      providers: committed
        ? workspace
            .filter((p) => p.instanceId === committed.instanceId)
            .map((p) => ({ ...p, models: p.models.filter((m) => m.slug === committed.model) }))
        : workspace,
      settings,
      projectId: input.projectId,
      now,
      role: input.role,
      demand,
      policy,
      parentProviderInstanceId:
        (inferred || followUp) && demand !== input.previousDemand
          ? undefined
          : input.parentProviderInstanceId,
      exclude,
      supportedAdapterInstanceIds: new Set(yield* providerAdapters.list()),
      runtimeMode: input.runtimeMode,
      requireRuntimeMode: input.requireRuntimeMode,
      interactionMode: input.interactionMode,
      staleAfterMs: autoRoutingStaleUsageMs(
        resolveServerBackgroundActivitySettings(settings).providerHealthRefreshInterval,
      ),
    };
    let choice = routeAuto(request);
    // Only inspect a proposed switch. Checking every adapter on every turn would
    // make routine follow-ups pay for providers they never use.
    if (input.role === "lead" && input.incumbent && !committed) {
      const source = input.incumbent.providerInstanceId;
      const supported = new Set(request.supportedAdapterInstanceIds);
      while (choice.status === "selected" && choice.selection.instanceId !== source) {
        const target = choice.selection.instanceId;
        const metadata = providerAdapters.getMetadata;
        const to = metadata ? yield* Effect.option(metadata(target)) : undefined;
        if (to && Option.isSome(to) && to.value.enabled) {
          const context = to.value.capabilities.context;
          if (
            context.canConsumeHandoffSummaries &&
            context.acceptsSyntheticUserContext &&
            context.supportsFullThreadHandoff &&
            context.supportsDeltaHandoff
          )
            break;
          const from = metadata ? yield* Effect.option(metadata(source)) : undefined;
          if (
            from &&
            Option.isSome(from) &&
            from.value.driver === to.value.driver &&
            from.value.continuationKey === to.value.continuationKey
          )
            break;
        }
        supported.delete(target);
        choice = routeAuto({ ...request, supportedAdapterInstanceIds: supported });
      }
    }
    const result = choice;
    if (result.status !== "selected") return result;
    if (peer && input.role === "review" && result.decision.plan) {
      return {
        ...result,
        decision: {
          ...result.decision,
          authorModel: input.exclude?.authorModel,
          plan: { ...result.decision.plan, reviewPeer: peer },
        },
      };
    }
    if (input.role !== "lead" || input.prompt === undefined) return result;
    let critics: (typeof AutoTurnPlan.Type)["critics"];
    let judgeChoice: AutoRouteModelRef | undefined;
    // Managed review admits only reviewers that cannot inherit tools or context, so a turn
    // without one falls back to single rather than to an unrestricted delegate.
    const managed = settings.autoMode.managedReview;
    const free = settings.autoMode.maxConcurrentAgents - (input.runningAgents ?? 0);
    let canReview =
      free > 0 &&
      inferred !== undefined &&
      demand !== "light" &&
      policy !== "speed" &&
      policy !== "cost_efficient" &&
      !noDelegation.test(input.prompt) &&
      input.interactionMode !== "plan";
    if (canReview && providerAdapters.getMetadata) {
      const lead = yield* Effect.option(providerAdapters.getMetadata(result.selection.instanceId));
      canReview =
        Option.isSome(lead) && lead.value.enabled && lead.value.capabilities.tools.supportsMcpTools;
    }
    const isolated = managed && canReview ? yield* isolatedReviewerIds : undefined;
    const notIsolated =
      isolated === undefined
        ? undefined
        : workspace.map((p) => p.instanceId).filter((id) => !isolated.has(id));
    const workflow = (): AutoWorkflow => {
      if (!canReview) return "single";
      const review = (level: AutoRoutingDemand) =>
        routeAuto({
          ...request,
          role: "review",
          incumbent: undefined,
          dimensions: autoDimensions("", level, "review"),
          requiresTools: false,
          demand: level,
          parentProviderInstanceId: result.selection.instanceId,
          exclude: {
            authorModel: {
              providerInstanceId: result.selection.instanceId,
              model: result.selection.model,
            },
            ...(notIsolated === undefined ? {} : { providerInstanceIds: notIsolated }),
          },
        });
      const hasRoom = (choice: { readonly headroomPercent?: number | undefined }) =>
        choice.headroomPercent === undefined ||
        choice.headroomPercent >= AUTO_ROUTING_SCARCITY_HEADROOM;
      const judge = review("standard");
      if (
        judge.status === "blocked" ||
        !hasRoom(judge) ||
        judge.reasons.includes("no_independent_model")
      )
        return "single";
      judgeChoice = {
        providerInstanceId: judge.selection.instanceId,
        model: judge.selection.model,
      };
      const keepCascade =
        policy === "balanced" &&
        input.previousWorkflow === "cascade" &&
        result.decision.plan?.ownership === "retained" &&
        input.incumbent?.policy === policy &&
        input.previousDemand === demand &&
        input.previousDimensions !== undefined &&
        dimensions.reasoning === input.previousDimensions.reasoning &&
        dimensions.generation === input.previousDimensions.generation &&
        dimensions.debugging === input.previousDimensions.debugging &&
        dimensions.tools === input.previousDimensions.tools;
      if (
        !keepCascade &&
        demand === "deep" &&
        free >= 2 &&
        (policy === "quality" ||
          Object.values(dimensions).filter((value) => value === "high").length >= 2)
      ) {
        const critic = review("deep");
        if (
          critic.status === "selected" &&
          hasRoom(critic) &&
          !critic.reasons.includes("no_independent_model")
        ) {
          const identify = (selection: typeof judge.selection) => {
            const provider = workspace.find((p) => p.instanceId === selection.instanceId);
            return provider?.models.find((m) => m.slug === selection.model);
          };
          const deep = identify(critic.selection);
          if (deep) {
            const partner = [judge, ...judge.alternatives].find((entry) => {
              const model = identify(entry.selection);
              return hasRoom(entry) && model && !sameAutoModel(model, deep);
            });
            if (partner) {
              critics = {
                standard: {
                  providerInstanceId: partner.selection.instanceId,
                  model: partner.selection.model,
                },
                deep: {
                  providerInstanceId: critic.selection.instanceId,
                  model: critic.selection.model,
                },
              };
              return "critique";
            }
          }
        }
      }
      return "cascade";
    };
    // Stronger only by tier until adapters declare comparable dimensions: a frontier repairer for a
    // non-frontier draft, independent of both the author and the judge.
    const strongerRepairer = (judge: AutoRouteModelRef): AutoRouteModelRef | undefined => {
      if (result.tier === undefined || result.tier === "frontier") return undefined;
      const judgeModel = workspace
        .find((p) => p.instanceId === judge.providerInstanceId)
        ?.models.find((m) => m.slug === judge.model);
      const repair = routeAuto({
        ...request,
        role: "review",
        incumbent: undefined,
        dimensions: autoDimensions("", "deep", "review"),
        requiresTools: false,
        demand: "deep",
        parentProviderInstanceId: result.selection.instanceId,
        exclude: {
          authorModel: {
            providerInstanceId: result.selection.instanceId,
            model: result.selection.model,
          },
          ...(notIsolated === undefined ? {} : { providerInstanceIds: notIsolated }),
          models: workspace.flatMap((provider) =>
            provider.models
              .filter((model) => sameAutoModel(model, judgeModel ?? { slug: judge.model }))
              .map((model) => ({ providerInstanceId: provider.instanceId, model: model.slug })),
          ),
        },
      });
      return repair.status === "selected" &&
        repair.tier === "frontier" &&
        !repair.reasons.includes("no_independent_model") &&
        (repair.headroomPercent === undefined ||
          repair.headroomPercent >= AUTO_ROUTING_SCARCITY_HEADROOM)
        ? { providerInstanceId: repair.selection.instanceId, model: repair.selection.model }
        : undefined;
    };
    const selectedWorkflow = workflow();
    const plan = result.decision.plan;
    const review = !managed
      ? undefined
      : selectedWorkflow === "critique" && critics
        ? planAutoReview({
            workflow: "critique",
            correctness: critics.deep,
            regression: critics.standard,
          })
        : selectedWorkflow === "cascade" && judgeChoice
          ? planAutoReview({
              workflow: "cascade",
              judge: judgeChoice,
              repair: strongerRepairer(judgeChoice),
            })
          : undefined;
    return {
      ...result,
      decision: {
        ...result.decision,
        workflow: selectedWorkflow,
        ...(plan
          ? {
              plan: {
                ...plan,
                ...(critics ? { critics } : {}),
                ...(settings.autoMode.leadRecovery && input.role === "lead"
                  ? { allowRecovery: true as const }
                  : {}),
              },
            }
          : {}),
        ...(review ? { review } : {}),
      },
    };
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

export const layer = Layer.effect(AutoRouter, make).pipe(Layer.provide(AutoQuota.layer));
