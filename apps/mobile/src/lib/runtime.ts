import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";

import { DpopProof, ManagedRelay } from "@drgloo/client-runtime/relay";
import { layerRemoteHttpClient } from "@drgloo/client-runtime/rpc";
import { RelayMobileClientId } from "@drgloo/contracts/relay";

import * as Dpop from "./dpop";
import * as NativeWebSocket from "../native/nativeWebSocket";
import * as Persistence from "../persistence/layer";
import { disposeOnFoundationReplace, type FoundationHotModule } from "./foundation-fast-refresh";
import { whenProtectedDataAvailable } from "./protectedData";

declare const module: { readonly hot?: FoundationHotModule } | undefined;

// Direct pairings renew key-bound sessions with this device key; no relay is ever contacted.
const layerDpopSigner = DpopProof.layerSigner({
  keyStore: "expo-secure-store",
  loadOrCreateKey: Dpop.loadOrCreateProofKey(),
});

// The shared authorization service requires a relay client; an empty URL builds the disabled one.
const layerRelayUnavailable = ManagedRelay.layer({ relayUrl: "", clientId: RelayMobileClientId });

const layerHttpClient = layerRemoteHttpClient(fetch);

type RuntimeLayerSource =
  | typeof layerRelayUnavailable
  | typeof layerDpopSigner
  | typeof NativeWebSocket.layer
  | typeof Dpop.layer
  | typeof layerHttpClient
  | typeof Persistence.layer;

const layerRuntime = Layer.merge(layerRelayUnavailable, NativeWebSocket.layer).pipe(
  Layer.provideMerge(layerDpopSigner),
  Layer.provideMerge(Dpop.layer),
  Layer.provideMerge(layerHttpClient),
  Layer.provideMerge(Persistence.layer),
  // These layers read the keychain and the database while they build, and a
  // failed build is kept for the life of the process.
  Layer.provide(Layer.effectDiscard(Effect.promise(whenProtectedDataAvailable))),
);

export const runtime: ManagedRuntime.ManagedRuntime<
  Layer.Success<RuntimeLayerSource>,
  Layer.Error<RuntimeLayerSource>
> = ManagedRuntime.make(layerRuntime);

export const layer: Layer.Layer<
  Layer.Success<RuntimeLayerSource>,
  Layer.Error<RuntimeLayerSource>
> = Layer.effectContext(runtime.contextEffect);

disposeOnFoundationReplace(typeof module === "undefined" ? undefined : module.hot, () =>
  runtime.dispose(),
);
