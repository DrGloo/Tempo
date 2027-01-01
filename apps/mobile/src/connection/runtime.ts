import { Connection, EnvironmentRegistry } from "@drgloo/client-runtime/connection";
import { ClientCapabilities } from "@drgloo/client-runtime/platform";
import * as ClientState from "@drgloo/client-runtime/state/client-state";
import type { PullRequestDiffLoader } from "@drgloo/client-runtime/state/pull-requests";
import { ShellSnapshotLoader } from "@drgloo/client-runtime/state/shell";
import {
  BoundedThreadSnapshotLoader,
  ThreadHistoryController,
} from "@drgloo/client-runtime/state/threads";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Atom from "effect/reactivity/Atom";
import * as Scope from "effect/Scope";
import { HttpClient } from "effect/http";
import { Platform } from "react-native";

import { onPostLaunchIdleReady } from "../features/home/home-launch-splash";
import type { FoundationHotModule } from "../lib/foundation-fast-refresh";
import { hotSwappableAtomRuntime } from "../lib/hot-swappable-atom-runtime";
import * as Runtime from "../lib/runtime";
import * as NativeWebSocket from "../native/nativeWebSocket";
import * as MobileStorage from "../persistence/mobile-storage";
import { appAtomRegistry } from "../state/atom-registry";
import { markPerfProbe } from "./app-state-wakeups";
import * as BackgroundActivity from "./background-activity";
import { MOBILE_RPC_SESSION_OPTIONS } from "./launch-hint";
import * as ConnectionPlatform from "./platform";

declare const module: { readonly hot?: FoundationHotModule } | undefined;

type PullRequestsStateModule = typeof import("@drgloo/client-runtime/state/pull-requests");

// Defers evaluating the ~1.2k LOC pull-requests state module until the first PR diff loads while
// providing the exact PullRequestDiffLoader service key in the runtime context.
const PULL_REQUEST_DIFF_LOADER_KEY =
  "@drgloo/client-runtime/state/pullRequestDiffHttp/PullRequestDiffLoader";

const layerLazyPullRequestDiffLoader: Layer.Layer<
  PullRequestDiffLoader.PullRequestDiffLoader,
  never,
  HttpClient.HttpClient
> = Layer.effectContext(
  Effect.gen(function* () {
    const services = yield* Effect.context<HttpClient.HttpClient>();
    const scope = yield* Scope.Scope;
    let resolved: PullRequestDiffLoader.PullRequestDiffLoader["Service"] | null = null;
    const loader: PullRequestDiffLoader.PullRequestDiffLoader["Service"] = {
      load: Effect.fn("MobileLazyPullRequestDiffLoader.load")(function* (prepared, input) {
        if (resolved === null) {
          const { PullRequestDiffLoader: mod } =
            require("@drgloo/client-runtime/state/pull-requests") as PullRequestsStateModule;
          const ctx = yield* Layer.buildWithScope(mod.layer, scope).pipe(
            Effect.provideContext(services),
          );
          resolved = Context.get(ctx, mod.PullRequestDiffLoader);
        }
        return yield* resolved.load(prepared, input);
      }),
    };
    return Context.makeUnsafe<PullRequestDiffLoader.PullRequestDiffLoader>(
      new Map([[PULL_REQUEST_DIFF_LOADER_KEY, loader]]),
    );
  }),
);

const layerProvidedConnectionPlatform = ConnectionPlatform.layer.pipe(Layer.provide(Runtime.layer));

const layerSnapshotLoader = Layer.mergeAll(
  layerLazyPullRequestDiffLoader,
  BoundedThreadSnapshotLoader.layer,
  ShellSnapshotLoader.layer,
  ThreadHistoryController.layer,
  Layer.succeed(ClientCapabilities.TimelineHistoryGaps, true),
);

const layerPostSplashBackgroundActivityReporter = Layer.effectDiscard(
  Effect.gen(function* () {
    const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
    const storage = yield* MobileStorage.MobileStorage;
    const parentScope = yield* Scope.Scope;
    const runPromise = Effect.runPromiseWith(yield* Effect.context<never>());
    let disposed = false;

    yield* Effect.acquireRelease(
      Effect.sync(() =>
        onPostLaunchIdleReady(() => {
          if (disposed) return;
          void runPromise(
            Layer.buildWithScope(
              BackgroundActivity.layerReporter.pipe(
                Layer.provide(
                  Layer.merge(
                    Layer.succeed(EnvironmentRegistry.EnvironmentRegistry, registry),
                    Layer.succeed(MobileStorage.MobileStorage, storage),
                  ),
                ),
              ),
              parentScope,
            ),
          ).catch(() => undefined);
        }),
      ),
      (cancel) =>
        Effect.sync(() => {
          disposed = true;
          cancel();
        }),
    );
  }),
);

// Built once the registry has started every saved environment's supervisor.
const layerFirstRequestQueuedMark = Layer.effectDiscard(
  Effect.sync(() => markPerfProbe("first-request-queued")),
);

const layerClientState = ClientState.layer();

type ConnectionLayerSource =
  | typeof layerClientState
  | typeof Connection.layer
  | typeof layerSnapshotLoader
  | typeof Runtime.layer
  | typeof ConnectionPlatform.layer
  | typeof BackgroundActivity.layerObserver
  | typeof layerPostSplashBackgroundActivityReporter
  | typeof layerFirstRequestQueuedMark;

const layerProvidedClientConnection = layerClientState.pipe(
  Layer.provideMerge(layerSnapshotLoader),
  Layer.provideMerge(
    Connection.layerWithOptions({
      // Android stops the timers that a route race needs while the app is closed.
      routeOrder: Platform.OS === "android" ? "responsive-in-foreground" : "responsive",
      ...MOBILE_RPC_SESSION_OPTIONS,
      modelCapabilityProfiles: true,
      sparseSettings: true,
      // Bearer pairings keep tickets: they connect today through proxies that drop upgrade headers.
      ...(NativeWebSocket.supportsHeaders ? { directWebSocketHeaders: "dpop" as const } : {}),
      // Halves idle pings.
      pingInterval: "10 seconds",
      // The default 15 s leaves a ping 5 s for its reply, too short on a weak mobile signal.
      pingTimeout: "20 seconds",
    }),
  ),
  Layer.provideMerge(
    Layer.mergeAll(
      Runtime.layer,
      layerProvidedConnectionPlatform,
      BackgroundActivity.layerObserver,
    ),
  ),
);

const layerConnection = Layer.merge(
  layerPostSplashBackgroundActivityReporter,
  layerFirstRequestQueuedMark,
).pipe(Layer.provideMerge(layerProvidedClientConnection));

export const connectionAtomRuntime: Atom.AtomRuntime<
  Layer.Success<ConnectionLayerSource>,
  Layer.Error<ConnectionLayerSource>
> = hotSwappableAtomRuntime({
  id: "tempo.mobile.connection-runtime",
  hotModule: typeof module === "undefined" ? undefined : module.hot,
  registry: appAtomRegistry,
  layer: layerConnection,
});
