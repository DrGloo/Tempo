import { ClientCapabilities, PlatformConnectionSource } from "@drgloo/client-runtime/platform";
import { ConnectionBlockedError, Wakeups } from "@drgloo/client-runtime/connection";
import { translatableDetail } from "@drgloo/client-runtime/errors";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import Constants from "expo-constants";
import * as Network from "expo-network";
import { msg } from "gt-react-native";
import { AppState } from "react-native";

import { authClientMetadata } from "../lib/authClientMetadata";
import * as Runtime from "../lib/runtime";
import { createMobileAppStateWakeupTracker } from "./app-state-wakeups";
import { appState } from "./background-activity";
import * as EnvironmentOwnedDataCleanup from "./environment-owned-data-cleanup";
import { refreshActiveLaunchHint } from "./launch-hint";
import * as NetworkStatus from "./network-status";
import * as ConnectionStorage from "./storage";
import { flushBootSnapshotSync } from "../persistence/boot-snapshot";

/** Wake connections on network path changes; online/offline misses Wi-Fi-to-cellular moves. */
const networkPathChanges = Stream.callback<"network-changed">((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      let active = true;
      let previous: Network.NetworkStateType | undefined;
      const record = (state: Network.NetworkState) => {
        const type = state.isConnected === true ? state.type : undefined;
        if (previous !== undefined && type !== undefined && type !== previous) {
          Queue.offerUnsafe(queue, "network-changed");
        }
        previous = type ?? previous;
      };
      // Seed the current type: the listener reports only changes and would miss the first move.
      void Network.getNetworkStateAsync()
        .then((state) => {
          if (active && previous === undefined && state.isConnected === true) {
            previous = state.type;
          }
        })
        .catch(() => undefined);
      const subscription = Network.addNetworkStateListener(record);
      return {
        remove: () => {
          active = false;
          subscription.remove();
        },
      };
    }),
    (subscription) => Effect.sync(() => subscription.remove()),
  ).pipe(Effect.asVoid),
);

const layerWakeups = Wakeups.layer({
  appState,
  changes: Stream.mergeAll(
    [
      Stream.callback<"application-active-probe" | "application-active-long">((queue) =>
        Effect.acquireRelease(
          Effect.gen(function* () {
            const nowMs = yield* Clock.currentTimeMillis;
            let seeded = false;
            const tracker = createMobileAppStateWakeupTracker({
              initialState: AppState.currentState,
              now: () => {
                if (!seeded) {
                  seeded = true;
                  return nowMs;
                }
                return Date.now();
              },
              onBackground: () => {
                flushBootSnapshotSync();
                refreshActiveLaunchHint();
              },
              onWakeup: (wakeup) => {
                Queue.offerUnsafe(queue, wakeup);
              },
            });
            return AppState.addEventListener("change", (state) => {
              tracker.handleAppStateChange(state);
            });
          }),
          (subscription) => Effect.sync(() => subscription.remove()),
        ).pipe(Effect.asVoid),
      ),
      networkPathChanges,
    ],
    { concurrency: "unbounded" },
  ),
});

// Tempo has no hosted account or relay: relay-managed connections are never constructed here.
const layerCapabilities = Layer.succeedContext(
  Context.make(
    ClientCapabilities.CloudSession,
    ClientCapabilities.CloudSession.of({
      identity: Effect.succeedNone,
      clerkToken: Effect.fail(
        new ConnectionBlockedError({
          reason: "unsupported",
          ...translatableDetail(msg("Relay connections are not supported in this app.")),
        }),
      ),
    }),
  ).pipe(
    Context.add(
      ClientCapabilities.PrimaryEnvironmentAuth,
      ClientCapabilities.PrimaryEnvironmentAuth.of({
        bearerToken: Effect.succeedNone,
      }),
    ),
    Context.add(
      ClientCapabilities.RelayDeviceIdentity,
      ClientCapabilities.RelayDeviceIdentity.of({ deviceId: Effect.succeedNone }),
    ),
    Context.add(
      ClientCapabilities.ClientPresentation,
      ClientCapabilities.ClientPresentation.of({
        metadata: authClientMetadata(Constants.expoConfig?.version),
      }),
    ),
    Context.add(
      ClientCapabilities.SshEnvironmentGateway,
      ClientCapabilities.SshEnvironmentGateway.of({
        provision: Effect.fn("ClientCapabilities.SshEnvironmentGateway.provision")(() =>
          Effect.fail(
            new ConnectionBlockedError({
              reason: "unsupported",
              ...translatableDetail(
                msg("{feature} environments are only available in the desktop app.", {
                  feature: "SSH",
                }),
              ),
            }),
          ),
        ),
        prepare: Effect.fn("ClientCapabilities.SshEnvironmentGateway.prepare")(() =>
          Effect.fail(
            new ConnectionBlockedError({
              reason: "unsupported",
              ...translatableDetail(
                msg("{feature} environments are only available in the desktop app.", {
                  feature: "SSH",
                }),
              ),
            }),
          ),
        ),
        disconnect: Effect.fn("ClientCapabilities.SshEnvironmentGateway.disconnect")(
          () => Effect.void,
        ),
      }),
    ),
  ),
);

const layerPlatformConnectionSource = Layer.succeed(
  PlatformConnectionSource.PlatformConnectionSource,
  PlatformConnectionSource.PlatformConnectionSource.of({
    registrations: Stream.empty,
  }),
);

const layerProvidedConnectionStorage = ConnectionStorage.layer.pipe(Layer.provide(Runtime.layer));
const layerProvidedCapabilities = layerCapabilities.pipe(Layer.provide(Runtime.layer));

type ConnectionPlatformLayerSource =
  | typeof layerProvidedConnectionStorage
  | typeof Runtime.layer
  | typeof NetworkStatus.layer
  | typeof layerWakeups
  | typeof layerProvidedCapabilities
  | typeof layerPlatformConnectionSource
  | typeof EnvironmentOwnedDataCleanup.layer;

export const layer: Layer.Layer<
  Layer.Success<ConnectionPlatformLayerSource>,
  Layer.Error<ConnectionPlatformLayerSource>,
  Layer.Services<ConnectionPlatformLayerSource>
> = Layer.mergeAll(
  layerProvidedConnectionStorage,
  Runtime.layer,
  NetworkStatus.layer,
  layerWakeups,
  layerProvidedCapabilities,
  layerPlatformConnectionSource,
  EnvironmentOwnedDataCleanup.layer,
);
