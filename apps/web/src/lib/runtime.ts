import * as ManagedRuntime from "effect/ManagedRuntime";
import type * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Socket from "effect/socket/Socket";

import { layerRemoteHttpClient } from "@drgloo/client-runtime/rpc";
import * as PrimaryEnvironmentHttpClient from "../environments/primary/httpClient";
import * as PrimaryEnvironmentHttpLayer from "../environments/primary/httpLayer";

import { DpopProof, ManagedRelay } from "@drgloo/client-runtime/relay";
import { RelayWebClientId } from "@drgloo/contracts/relay";

import * as Dpop from "./dpop";
import * as ClientTracer from "../observability/clientTracer";

// Key-bound (DPoP) sessions with the user's own environments sign with this browser key.
const layerDpopSigner = DpopProof.layerSigner({
  keyStore: "indexed-db",
  loadOrCreateKey: Dpop.loadOrCreateProofKey(),
});

// Tempo is local-only. The connection runtime still requires a relay client, so it gets the
// disabled one: a URL that is not a secure origin makes every relay request fail without a fetch.
const layerDisabledManagedRelay = ManagedRelay.layer({
  relayUrl: "",
  clientId: RelayWebClientId,
}).pipe(Layer.provideMerge(layerDpopSigner));

const layerHttpClient = layerRemoteHttpClient((input, init) => globalThis.fetch(input, init));

type RuntimeLayerSource =
  | typeof layerHttpClient
  | typeof Dpop.layer
  | typeof Socket.layerWebSocketConstructorGlobal
  | typeof ClientTracer.layer
  | typeof layerDisabledManagedRelay;

// A ManagedRuntime keeps a failed build forever. Provide this layer directly where a later attempt
// must recover, such as after the desktop app had no address for its server yet.
export const primaryHttpLayer = PrimaryEnvironmentHttpClient.layer.pipe(
  Layer.provide(PrimaryEnvironmentHttpLayer.layer),
);

const primaryHttpRuntime = ManagedRuntime.make(primaryHttpLayer);

export type PrimaryHttpEffectRunner = <A, E>(
  effect: Effect.Effect<A, E, PrimaryEnvironmentHttpClient.PrimaryEnvironmentHttpClient>,
) => Promise<A>;

const livePrimaryHttpRunner: PrimaryHttpEffectRunner = (effect) =>
  primaryHttpRuntime.runPromise(effect);

let primaryHttpRunner = livePrimaryHttpRunner;

export const runPrimaryHttp = <A, E>(
  effect: Effect.Effect<A, E, PrimaryEnvironmentHttpClient.PrimaryEnvironmentHttpClient>,
) => primaryHttpRunner(effect);

export function __setPrimaryHttpRunnerForTests(runner?: PrimaryHttpEffectRunner): void {
  primaryHttpRunner = runner ?? livePrimaryHttpRunner;
}

const layerRuntime = Layer.mergeAll(
  layerHttpClient,
  Dpop.layer,
  Socket.layerWebSocketConstructorGlobal,
  ClientTracer.layer,
  layerDisabledManagedRelay.pipe(Layer.provide(Layer.mergeAll(layerHttpClient, Dpop.layer))),
);

const runtime: ManagedRuntime.ManagedRuntime<
  Layer.Success<RuntimeLayerSource>,
  Layer.Error<RuntimeLayerSource>
> = ManagedRuntime.make(layerRuntime);

export const layer: Layer.Layer<
  Layer.Success<RuntimeLayerSource>,
  Layer.Error<RuntimeLayerSource>
> = Layer.effectContext(runtime.contextEffect);
