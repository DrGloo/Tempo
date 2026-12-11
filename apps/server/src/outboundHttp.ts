import * as NodeModule from "node:module";
import * as NodeNet from "node:net";
import * as NodeTls from "node:tls";

import { isPrivateNetworkHost } from "@drgloo/shared/hostClassification";
import type * as Undici from "undici";

// undici is external to the CLI bundle; Node single-executables can load it from disk only with require.
const requireUndici = NodeModule.createRequire(import.meta.url);
export const loadUndici = () => requireUndici("undici") as typeof Undici;

/** Node 26 bundles h2-capable undici 8; Node 22/24 and Electron stay on HTTP/1.1 with 6/7. */
export const builtinFetchUsesHttp2 = (bundledUndiciVersion: string | undefined) =>
  Number.parseInt(bundledUndiciVersion ?? "", 10) >= 8;

type ProxyEnv = Readonly<Record<string, string | undefined>>;

const PROXY_VARIABLES = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"];

const proxyConfigured = (env: ProxyEnv) =>
  PROXY_VARIABLES.some((name) => (env[name]?.trim() ?? "") !== "");

const optionalProxy = (key: "httpProxy" | "httpsProxy", value: string | undefined) =>
  value === undefined || value.trim() === "" ? {} : { [key]: value };

/**
 * Loopback, tailnet, LAN and link-local hosts. A proxy does not tunnel plain http, and peer links
 * send credentials over plain http to loopback and tailnet hosts, so these never reach a proxy.
 */
const connectsDirectly = (origin: Undici.Dispatcher.DispatchOptions["origin"]) => {
  const hostname = origin === undefined ? undefined : URL.parse(String(origin))?.hostname;
  return hostname !== undefined && isPrivateNetworkHost(hostname);
};

/** Sends private destinations to `direct` and everything else to `proxied`. */
export const routeByDestination = (
  direct: Undici.Dispatcher,
  proxied: Pick<Undici.Dispatcher, "dispatch">,
): Undici.Dispatcher =>
  direct.compose(
    (dispatch) => (options, handler) =>
      connectsDirectly(options.origin)
        ? dispatch(options, handler)
        : proxied.dispatch(options, handler),
  );

/**
 * A dispatcher on HTTP/1.1 that uses the proxy settings of --use-env-proxy / NODE_USE_ENV_PROXY
 * when fetch does. `connect` reaches only connections made from here, never a proxy's side.
 */
export function makeHttp1Dispatcher(
  undici: typeof Undici,
  options: Pick<Undici.Agent.Options, "connect"> = {},
  // Node's agent comes from its internal undici copy, so `instanceof` against the npm class is false.
  proxy: Undici.EnvHttpProxyAgent.Options | undefined = undici.getGlobalDispatcher().constructor
    .name === "EnvHttpProxyAgent"
    ? {}
    : undefined,
): Undici.Dispatcher {
  return proxy === undefined
    ? new undici.Agent({ ...options, allowH2: false })
    : new undici.EnvHttpProxyAgent({
        ...proxy,
        ...options,
        allowH2: false,
        // ProxyAgent's connector forces h2 and ignores allowH2; replace it for HTTPS proxies.
        clientFactory: (origin) => new undici.Pool(origin, { allowH2: false }),
      });
}

/**
 * Keeps the EnvHttpProxyAgent installed by --use-env-proxy / NODE_USE_ENV_PROXY, and installs one
 * when only a proxy variable is set. Private destinations always go direct; see `connectsDirectly`.
 */
export function installHttp1FetchDispatcher(env: ProxyEnv = process.env): void {
  const undici = loadUndici();
  // Node's agent comes from its internal undici copy, so `instanceof` against the npm class is false.
  const usesEnvProxy =
    undici.getGlobalDispatcher().constructor.name === "EnvHttpProxyAgent" || proxyConfigured(env);
  const direct = makeHttp1Dispatcher(undici, {}, undefined);
  undici.setGlobalDispatcher(
    usesEnvProxy
      ? routeByDestination(
          direct,
          makeHttp1Dispatcher(
            undici,
            {},
            {
              ...optionalProxy("httpProxy", env.HTTP_PROXY ?? env.http_proxy),
              ...optionalProxy("httpsProxy", env.HTTPS_PROXY ?? env.https_proxy),
              noProxy: env.NO_PROXY ?? env.no_proxy ?? "",
            },
          ),
        )
      : direct,
  );
}

/**
 * Avoids uncaught idle-timeout errors on h2 streams (https://github.com/nodejs/undici/issues/5936),
 * and honors HTTPS_PROXY / HTTP_PROXY, which Node's fetch ignores without NODE_USE_ENV_PROXY.
 */
export function configureOutboundFetch(
  env: ProxyEnv = process.env,
  bundledUndiciVersion = process.versions.undici,
): void {
  if (builtinFetchUsesHttp2(bundledUndiciVersion) || proxyConfigured(env)) {
    installHttp1FetchDispatcher(env);
  }
}

type CaStore = Pick<typeof NodeTls, "getCACertificates" | "setDefaultCACertificates">;

/**
 * Trusts roots from the OS store as well, as the GitHub CLI, curl and browsers do, so a corporate
 * proxy's CA trusted in the macOS Keychain works without NODE_EXTRA_CA_CERTS or --use-system-ca.
 */
export function trustSystemCaCertificates(tls: CaStore = NodeTls): void {
  const current = tls.getCACertificates("default");
  // --use-openssl-ca roots are not enumerable; replacing the list would discard them.
  if (current.length === 0) return;
  const known = new Set(current);
  const added = tls.getCACertificates("system").filter((certificate) => !known.has(certificate));
  if (added.length > 0) tls.setDefaultCACertificates([...current, ...added]);
}

// @types/node does not declare setTypeOfService yet.
type TypeOfServiceSocket = {
  setTypeOfService?: (this: NodeNet.Socket, typeOfService: number) => NodeNet.Socket;
};

// Bundled undici calls this from a socket callback without catching. On macOS,
// EINVAL after a peer reset must not exit the server over an optional QoS hint.
export function ignoreMacosTypeOfServiceEinval(
  // oxlint-disable-next-line tempo/no-global-process-runtime -- Runs before ACP dispatch without loading the Effect graph.
  platform = process.platform,
  socketPrototype: TypeOfServiceSocket = NodeNet.Socket.prototype as TypeOfServiceSocket,
): void {
  if (platform !== "darwin") return;
  const setTypeOfService = socketPrototype.setTypeOfService;
  if (typeof setTypeOfService !== "function") return;
  socketPrototype.setTypeOfService = function (...args) {
    try {
      return setTypeOfService.apply(this, args);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EINVAL") return this;
      throw error;
    }
  };
}

type SystemCaStore = {
  getCACertificates: typeof NodeTls.getCACertificates;
  setDefaultCACertificates?: typeof NodeTls.setDefaultCACertificates | undefined;
};

/**
 * Node trusts only its bundled roots, so a TLS-inspecting proxy whose CA is in the OS store
 * (as `gh` and curl honor) fails every in-process fetch. Same as --use-system-ca, but at runtime.
 */
export function trustSystemCertificates(tls: SystemCaStore = NodeTls): void {
  const current = tls.getCACertificates("default");
  // --use-openssl-ca roots are not enumerable; replacing the list would discard them.
  if (current.length === 0) return;
  const ca = [...new Set([...current, ...tls.getCACertificates("system")])];
  if (tls.setDefaultCACertificates) {
    tls.setDefaultCACertificates(ca);
    return;
  }
  // Node 22.16-22.18 and 23 cannot replace the default store at runtime, so hand fetch the list.
  const undici = requireUndici("undici") as typeof Undici;
  undici.setGlobalDispatcher(new undici.Agent({ allowH2: false, connect: { ca } }));
}

/**
 * Node's 250 ms Happy Eyeballs attempt timeout abandons a working-but-slow IPv4
 * connect when IPv6 is advertised but unroutable, which broke the ACP registry
 * fetch. A larger `--network-family-autoselection-attempt-timeout` still wins.
 */
export function extendConnectionAttemptTimeout(): void {
  NodeNet.setDefaultAutoSelectFamilyAttemptTimeout(
    Math.max(NodeNet.getDefaultAutoSelectFamilyAttemptTimeout(), 1_000),
  );
}
