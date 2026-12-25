import { type AutoRouteModelRef } from "@drgloo/contracts/autoRouting";
import { type ModelSelection } from "@drgloo/contracts/modelSelection";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

const fallbackMs = 15 * 60_000;

const make = Effect.sync(() => {
  let entries: ReadonlyArray<AutoRouteModelRef & { until: number }> = [];
  const active = (now: number) => {
    if (entries.length) entries = entries.filter((entry) => entry.until > now);
    return entries;
  };
  const record = Effect.fn("AutoQuota.record")(function* (
    { instanceId, model }: ModelSelection,
    resetAt?: string | null,
  ) {
    const now = yield* Clock.currentTimeMillis;
    const reset = Date.parse(resetAt ?? "");
    const until = Number.isFinite(reset) ? reset : now + fallbackMs;
    if (until <= now) return;
    const current = active(now);
    const matches = (entry: AutoRouteModelRef) =>
      entry.providerInstanceId === instanceId && entry.model === model;
    const previous = current.find(matches);
    if (previous && previous.until >= until) return;
    entries = [
      ...current.filter((entry) => !matches(entry)),
      { providerInstanceId: instanceId, model, until },
    ];
  });
  return { active, record };
});

export class AutoQuota extends Context.Service<AutoQuota, Effect.Success<typeof make>>()(
  "@drgloo/tempo/orchestration-v2/AutoQuota",
) {}

export const layer = Layer.effect(AutoQuota, make);
