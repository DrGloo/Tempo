import { type RemoteOpenTarget } from "@drgloo/contracts";
import { isLocalLoopbackHost, isTailnetHost } from "@drgloo/shared/hostClassification";
import * as HostProcess from "@drgloo/shared/HostProcess";
import * as NetService from "@drgloo/shared/Net";
import { readTailscaleSshEnabled } from "@drgloo/tailscale";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { makeStaleWhileRevalidate } from "./staleWhileRevalidate.ts";
import * as TailnetDiscovery from "./TailnetDiscovery.ts";

const SSH_PORT = 22;
const TARGETS_CACHE_TTL = "60 seconds";

export class RemoteOpenTargets extends Context.Service<
  RemoteOpenTargets,
  {
    readonly resolveTargets: () => Effect.Effect<ReadonlyArray<RemoteOpenTarget>>;
    /** Waits for an expired value's refresh instead of answering stale. */
    readonly resolveSettledTargets: () => Effect.Effect<ReadonlyArray<RemoteOpenTarget>>;
  }
>()("@drgloo/tempo/environment/RemoteOpenTargets") {}

/** @public */
export const make = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const net = yield* NetService.NetService;
  const readTailnet = yield* TailnetDiscovery.makeReadTailnet;

  const sshdListensOnAny = (addresses: Iterable<string>) =>
    Effect.forEach(addresses, (address) => net.hasListenerOnHost(SSH_PORT, address), {
      concurrency: "unbounded",
    }).pipe(Effect.map((listening) => listening.includes(true)));

  const discoverTargets = Effect.gen(function* () {
    const username = yield* HostProcess.Username;

    const tailnet = yield* readTailnet;
    const hostAddresses = [...(yield* yield* HostProcess.Addresses)];
    // Status lists only IPv4; take the tailnet IPv6 address from the interfaces.
    const tailnetAddresses = new Set([
      ...(tailnet?.ipv4Addresses ?? []),
      ...hostAddresses.filter(isTailnetHost),
    ]);

    const targets: Array<RemoteOpenTarget> = [];

    // Probe the addresses each peer dials: sshd may be bound (ListenAddress) to
    // loopback, the LAN or the tailnet alone, and Tailscale SSH needs no sshd.
    if (tailnet !== null) {
      const sshRoute =
        (yield* sshdListensOnAny(tailnetAddresses)) ||
        (tailnet.fromCli &&
          (yield* readTailscaleSshEnabled.pipe(
            Effect.orElseSucceed(() => false),
            Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
          )));
      if (sshRoute) {
        targets.push({
          kind: "tailscale",
          host: tailnet.magicDnsName,
          ...(username === null ? {} : { username }),
        });
      }
    }

    const lanAddresses = hostAddresses.filter(
      (address) => !isLocalLoopbackHost(address) && !tailnetAddresses.has(address),
    );
    if (!(yield* sshdListensOnAny(lanAddresses))) return targets;

    // hostname() may be an FQDN; mDNS always uses <first-label>.local.
    const hostname = yield* HostProcess.Hostname;
    const shortHostname = hostname.split(".")[0]?.trim();
    if (shortHostname !== undefined && shortHostname.length > 0) {
      targets.push({
        kind: "mdns",
        host: `${shortHostname}.local`,
        ...(username === null ? {} : { username }),
      });
    }

    return targets;
  });

  // Advertised on every client connect; probing sshd and tailscaled is slow
  // on a loaded host, so serve the last result while it refreshes.
  const cachedTargets = yield* makeStaleWhileRevalidate(discoverTargets, TARGETS_CACHE_TTL);

  return RemoteOpenTargets.of({
    resolveTargets: Effect.fn("RemoteOpenTargets.resolveTargets")(function () {
      return cachedTargets.read;
    }),
    resolveSettledTargets: Effect.fn("RemoteOpenTargets.resolveSettledTargets")(function () {
      return cachedTargets.settled;
    }),
  });
});

export const layer = Layer.effect(RemoteOpenTargets, make);
