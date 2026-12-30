import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import { Platform } from "react-native";

import { DpopProof, ManagedRelay } from "@drgloo/client-runtime/relay";
import { layerRemoteHttpClient } from "@drgloo/client-runtime/rpc";
import { RelayMobileClientId } from "@drgloo/contracts/relay";

import { markPerfProbe } from "../connection/app-state-wakeups";
import * as Dpop from "./dpop";
import * as NativeWebSocket from "../native/nativeWebSocket";
import * as Persistence from "../persistence/layer";
import { disposeOnFoundationReplace, type FoundationHotModule } from "./foundation-fast-refresh";
import { isProtectedDataAvailableNow, whenProtectedDataAvailable } from "./protectedData";
import { withLiveConnections } from "./liveFetch";

declare const module: { readonly hot?: FoundationHotModule } | undefined;

// Direct pairings renew key-bound sessions with this device key; no relay is ever contacted.
const layerDpopSigner = DpopProof.layerSigner({
  keyStore: "expo-secure-store",
  loadOrCreateKey: Dpop.loadOrCreateProofKey(),
});

// The shared authorization service requires a relay client; an empty URL builds the disabled one.
const layerRelayUnavailable = ManagedRelay.layer({ relayUrl: "", clientId: RelayMobileClientId });

function createAndroidPlatformFetch(): typeof globalThis.fetch {
  if (
    Platform.OS !== "android" ||
    (typeof process !== "undefined" && Boolean(process.env?.VITEST))
  ) {
    return fetch;
  }
  const { fetch: expoFetch } = require("expo/fetch") as typeof import("expo/fetch");
  // Expo's native JSI fetch talks directly to OkHttp without React Native's XMLHttpRequest +
  // BlobModule/FileReader bridge, and omitting browser cookies avoids Android WebView CookieManager
  // cold-start stalls on token-authorized API requests.
  return ((input, init) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    let headers = init?.headers;
    if (init?.cache === "no-store") {
      const normalized = new Headers(headers);
      if (!normalized.has("cache-control")) {
        normalized.set("cache-control", "no-store");
      }
      headers = normalized;
    }
    return expoFetch(url, {
      ...(init?.method === undefined ? {} : { method: init.method }),
      ...(headers === undefined ? {} : { headers }),
      ...(init?.body === undefined || init.body === null ? {} : { body: init.body as never }),
      ...(init?.signal === undefined ? {} : { signal: init.signal }),
      credentials: init?.credentials ?? "omit",
      ...(init?.redirect === undefined ? {} : { redirect: init.redirect }),
    }) as unknown as Promise<Response>;
  }) satisfies typeof globalThis.fetch;
}

const layerHttpClient = layerRemoteHttpClient(withLiveConnections(createAndroidPlatformFetch()));

// Check protected data synchronously first so foreground launches never yield behind bundle
// evaluation via `Effect.promise`. Locked background launches fall back to awaiting unlock.
const waitForProtectedData = Effect.suspend(() =>
  isProtectedDataAvailableNow() ? Effect.void : Effect.promise(whenProtectedDataAvailable),
).pipe(Effect.tap(() => Effect.sync(() => markPerfProbe("protected-data-available"))));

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
  Layer.provide(Layer.effectDiscard(waitForProtectedData)),
);

export const runtime: ManagedRuntime.ManagedRuntime<
  Layer.Success<RuntimeLayerSource>,
  Layer.Error<RuntimeLayerSource>
> = ManagedRuntime.make(layerRuntime);

export const layer: Layer.Layer<
  Layer.Success<RuntimeLayerSource>,
  Layer.Error<RuntimeLayerSource>
> = Layer.effectContext(
  runtime.contextEffect.pipe(Effect.tap(() => Effect.sync(() => markPerfProbe("storage-ready")))),
);

disposeOnFoundationReplace(typeof module === "undefined" ? undefined : module.hot, () =>
  runtime.dispose(),
);
