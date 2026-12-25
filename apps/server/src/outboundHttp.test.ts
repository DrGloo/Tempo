import * as NodeHttp2 from "node:http2";
import * as NodeNet from "node:net";
import * as NodeTls from "node:tls";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@drgloo/shared/HostProcess";
import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as FileSystem from "effect/FileSystem";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Undici from "undici";
import { afterAll, afterEach, beforeAll, describe, expect, vi } from "vite-plus/test";
import {
  builtinFetchUsesHttp2,
  configureOutboundFetch,
  ignoreMacosTypeOfServiceEinval,
  installHttp1FetchDispatcher,
  routeByDestination,
  trustSystemCertificates,
} from "./outboundHttp.ts";

// Non-secret, self-signed 127.0.0.1 certificate, valid until 2126; ALPN h2 requires TLS.
const TEST_KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg3EwCztQysKTvzdcR
g0LWq+axzUd4tHi9PyMdqh7PlGShRANCAARfQpoLgv/tOsHWCLriDza7Ruaey2b7
mR/nS6mLu6W7+agkEqDm0mE3F/ngpPjL4Jj0IGadeMcKNKFRSBgiLdfn
-----END PRIVATE KEY-----
`;
const TEST_CERT = `-----BEGIN CERTIFICATE-----
MIIBsDCCAVagAwIBAgIUWbn2Wt5kTxii1UU57NJMt/wTaUgwCgYIKoZIzj0EAwIw
JDEiMCAGA1UEAwwZdDNjb2RlIG91dGJvdW5kIGh0dHAgdGVzdDAgFw0yNjEwMTEy
MjQyMzZaGA8yMTI2MDkxNzIyNDIzNlowJDEiMCAGA1UEAwwZdDNjb2RlIG91dGJv
dW5kIGh0dHAgdGVzdDBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABF9CmguC/+06
wdYIuuIPNrtG5p7LZvuZH+dLqYu7pbv5qCQSoObSYTcX+eCk+MvgmPQgZp14xwo0
oVFIGCIt1+ejZDBiMB0GA1UdDgQWBBSsekAc30Q/zdIE/tvVDQKJL5oiCDAfBgNV
HSMEGDAWgBSsekAc30Q/zdIE/tvVDQKJL5oiCDAPBgNVHRMBAf8EBTADAQH/MA8G
A1UdEQQIMAaHBH8AAAEwCgYIKoZIzj0EAwIDSAAwRQIgebUrkyP56242EJB7nCV7
A+Ke/q0rNPya3fjQa9O5B+kCIQC1SfmdNaFcNJ4JINlus4FfrRnfKiADS2MIJR9f
99BN0A==
-----END CERTIFICATE-----
`;

const server = NodeHttp2.createSecureServer(
  { allowHTTP1: true, key: TEST_KEY, cert: TEST_CERT },
  (request, response) => response.end(request.httpVersion),
);
let origin = "";
const defaultCaCertificates = NodeTls.getCACertificates("default");
const defaultDispatcher = Undici.getGlobalDispatcher();
const defaultAttemptTimeout = NodeNet.getDefaultAutoSelectFamilyAttemptTimeout();

beforeAll(async () => {
  NodeTls.setDefaultCACertificates([...defaultCaCertificates, TEST_CERT]);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `https://127.0.0.1:${(server.address() as NodeNet.AddressInfo).port}/`;
});

afterEach(() => {
  Undici.setGlobalDispatcher(defaultDispatcher);
  NodeNet.setDefaultAutoSelectFamilyAttemptTimeout(defaultAttemptTimeout);
});

afterAll(async () => {
  NodeTls.setDefaultCACertificates(defaultCaCertificates);
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const versionViaGlobalDispatcher = async () => (await Undici.request(origin)).body.text();

const versionViaBuiltinFetch = () =>
  HttpClient.get(origin).pipe(
    Effect.flatMap((response) => response.text),
    Effect.provide(FetchHttpClient.layer),
  );

describe("installHttp1FetchDispatcher", () => {
  it("makes the global dispatcher negotiate HTTP/1.1, with or without the env proxy agent", async () => {
    Undici.setGlobalDispatcher(new Undici.Agent());
    expect(await versionViaGlobalDispatcher()).toBe("2.0");

    installHttp1FetchDispatcher({});
    expect(await versionViaGlobalDispatcher()).toBe("1.1");

    Undici.setGlobalDispatcher(new Undici.EnvHttpProxyAgent());
    installHttp1FetchDispatcher({});
    expect(await versionViaGlobalDispatcher()).toBe("1.1");
  });

  // Only bundled undici 8 (Node 26+) offers fetch h2 and can prove dispatcher replacement.
  it.effect.runIf(builtinFetchUsesHttp2(process.versions.undici))(
    "moves the built-in fetch off HTTP/2",
    () =>
      Effect.gen(function* () {
        expect(yield* versionViaBuiltinFetch()).toBe("2.0");
        installHttp1FetchDispatcher();
        expect(yield* versionViaBuiltinFetch()).toBe("1.1");
      }),
  );
});

describe("routeByDestination", () => {
  class RecordingDispatcher extends Undici.Dispatcher {
    readonly origins: Array<string> = [];
    override dispatch(options: Undici.Dispatcher.DispatchOptions) {
      this.origins.push(String(options.origin));
      return true;
    }
  }

  it("never hands a loopback, tailnet, LAN or link-local destination to the proxy", () => {
    const direct = new RecordingDispatcher();
    const proxied = new RecordingDispatcher();
    const router = routeByDestination(direct, proxied);
    const privateOrigins = [
      "http://127.0.0.2:3773",
      "http://localhost:3773",
      "http://[::1]:3773",
      "http://[::ffff:127.0.0.1]:3773",
      "http://peer.tail1234.ts.net:3773",
      "http://100.101.102.103:3773",
      "http://[fd7a:115c:a1e0::1]:3773",
      "http://10.1.2.3",
      "http://172.20.0.4",
      "http://192.168.1.20:3773",
      "http://169.254.169.254",
      "http://[fd12:3456::1]",
      "http://[fe80::1]",
    ];
    const publicOrigins = ["https://api.example.com", "http://203.0.113.7", "http://172.32.0.1"];
    for (const origin of [...privateOrigins, ...publicOrigins]) {
      router.dispatch({ origin, path: "/", method: "GET" }, {});
    }

    expect(direct.origins).toEqual(privateOrigins);
    expect(proxied.origins).toEqual(publicOrigins);
  });
});

describe("configureOutboundFetch", () => {
  it("sends public hosts to the proxy and private ones, or NO_PROXY ones, direct", async () => {
    const proxied: Array<string> = [];
    const proxy = NodeNet.createServer((socket) =>
      socket.once("data", (chunk) => {
        proxied.push(chunk.toString().split("\r\n", 1)[0]!);
        socket.destroy();
      }),
    );
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    try {
      const proxyUrl = `http://127.0.0.1:${(proxy.address() as NodeNet.AddressInfo).port}`;
      configureOutboundFetch(
        { HTTPS_PROXY: proxyUrl, HTTP_PROXY: proxyUrl, NO_PROXY: "unproxied.invalid" },
        "7.12.0",
      );
      // A plain-http peer link on loopback or the tailnet sends its pairing code unencrypted.
      for (const url of ["http://127.0.0.2:9/", "https://unproxied.invalid/"]) {
        await expect(Undici.request(url)).rejects.toThrow();
      }
      expect(proxied).toEqual([]);

      await expect(Undici.request("http://plain.invalid/")).rejects.toThrow();
      await expect(Undici.request("https://tunneled.invalid/")).rejects.toThrow();
      expect(proxied).toEqual([
        "GET http://plain.invalid/ HTTP/1.1",
        "CONNECT tunneled.invalid:443 HTTP/1.1",
      ]);
    } finally {
      await new Promise<void>((resolve) => proxy.close(() => resolve()));
    }
  });

  it("routes fetch through HTTPS_PROXY without NODE_USE_ENV_PROXY, never for loopback", async () => {
    const direct = new Undici.Agent();
    Undici.setGlobalDispatcher(direct);
    configureOutboundFetch({}, "7.12.0");
    expect(Undici.getGlobalDispatcher()).toBe(direct);

    // The proxy records the request line and hangs up.
    const proxied: Array<string> = [];
    const proxy = NodeNet.createServer((socket) =>
      socket.once("data", (chunk) => {
        proxied.push(chunk.toString().split("\r\n", 1)[0]!);
        socket.destroy();
      }),
    );
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = proxy.address() as NodeNet.AddressInfo;
      configureOutboundFetch({ HTTPS_PROXY: `http://127.0.0.1:${port}` }, "7.12.0");
      expect(await versionViaGlobalDispatcher()).toBe("1.1");
      await expect(Undici.request("https://proxied.invalid/")).rejects.toThrow();
      expect(proxied).toEqual(["CONNECT proxied.invalid:443 HTTP/1.1"]);
    } finally {
      await new Promise<void>((resolve) => proxy.close(() => resolve()));
    }
  });
});

const runNode = Effect.fnUntraced(function* (
  args: Array<string>,
  env?: Record<string, string | undefined>,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(
    ChildProcess.make(process.execPath, args, { env, extendEnv: true }),
  );
  return yield* Effect.all(
    {
      stdout: child.stdout.pipe(Stream.decodeText(), Stream.mkString),
      stderr: child.stderr.pipe(Stream.decodeText(), Stream.mkString),
      exitCode: child.exitCode.pipe(Effect.map(Number)),
    },
    { concurrency: "unbounded" },
  );
}, Effect.scoped);

describe("trustSystemCertificates", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("preserves OpenSSL trust when only extra certificates are enumerable", () => {
    trustSystemCertificates({
      getCACertificates: (type) =>
        type === "system" ? [TEST_CERT] : [NodeTls.rootCertificates[0]!],
      setDefaultCACertificates: () => expect.unreachable("OpenSSL roots cannot be replaced"),
    });
  });

  it("skips an expired system CA", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2127, 0, 1) });
    try {
      trustSystemCertificates({
        getCACertificates: (type) => {
          if (type === "system") return [TEST_CERT];
          return type === "default" ? [NodeTls.rootCertificates[0]!] : [];
        },
        setDefaultCACertificates: () => expect.unreachable("The only new CA has expired"),
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it.effect.each([
    { path: "Node TLS", fallback: false },
    { path: "the HTTP/1.1 proxy dispatcher", fallback: true },
  ])("trusts a system-only CA via $path", ({ fallback }) =>
    Effect.gen(function* () {
      const previous = NodeTls.getCACertificates("default");
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => NodeTls.setDefaultCACertificates(previous)),
      );
      NodeTls.setDefaultCACertificates(defaultCaCertificates);
      vi.stubEnv("no_proxy", "127.0.0.1");
      Undici.setGlobalDispatcher(new Undici.EnvHttpProxyAgent());
      expect(yield* Effect.flip(versionViaBuiltinFetch())).toMatchObject({
        reason: {
          _tag: "TransportError",
          cause: { cause: { code: "DEPTH_ZERO_SELF_SIGNED_CERT" } },
        },
      });
      trustSystemCertificates({
        getCACertificates: (type) =>
          type === "system" ? [TEST_CERT] : NodeTls.getCACertificates(type),
        setDefaultCACertificates: fallback ? undefined : NodeTls.setDefaultCACertificates,
      });
      const version = yield* versionViaBuiltinFetch();
      expect(Undici.getGlobalDispatcher()).toBeInstanceOf(Undici.EnvHttpProxyAgent);
      if (fallback) expect(version).toBe("1.1");
    }).pipe(Effect.scoped),
  );
});

describe("ignoreMacosTypeOfServiceEinval", () => {
  const errnoError = (code: string) =>
    Object.assign(new Error(`setTypeOfService ${code}`), { code, syscall: "setTypeOfService" });

  it("swallows only an Error with code EINVAL on macOS", () => {
    let error: unknown = errnoError("EINVAL");
    const prototype = {
      setTypeOfService(this: NodeNet.Socket, _typeOfService: number): NodeNet.Socket {
        throw error;
      },
    };
    ignoreMacosTypeOfServiceEinval("darwin", prototype);

    const socket = new NodeNet.Socket();
    expect(prototype.setTypeOfService.call(socket, 0)).toBe(socket);

    error = errnoError("EPERM");
    expect(() => prototype.setTypeOfService.call(socket, 0)).toThrow(error);

    error = { code: "EINVAL" };
    expect(() => prototype.setTypeOfService.call(socket, 0)).toThrow();
  });
});

describe("trustSystemCertificates", () => {
  // OpenSSL reads the Linux system store from SSL_CERT_FILE; macOS and Windows use their own APIs.
  // The second case is the path for runtimes without tls.setDefaultCACertificates (Node < 22.19).
  // The fallback dispatcher must also keep fetch on HTTP/1.1, as bundled undici 6/7 does.
  for (const [name, store, version] of [
    ["replaces the default store", "NodeTls", /^(1\.1|2\.0)$/],
    [
      "falls back to a fetch dispatcher without setDefaultCACertificates",
      "{ getCACertificates: NodeTls.getCACertificates }",
      /^1\.1$/,
    ],
  ] as const) {
    it.effect.runIf(HostProcess.Platform.defaultValue() === "linux")(
      `lets built-in fetch trust a CA that only the system store has: ${name}`,
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const directory = yield* fs.makeTempDirectoryScoped();
          const systemStore = `${directory}/system.pem`;
          yield* fs.writeFileString(systemStore, TEST_CERT);
          const child = yield* runNode(
            [
              "--input-type=module",
              "--eval",
              `
import * as NodeTls from "node:tls";
import { trustSystemCertificates } from ${JSON.stringify(new URL("./outboundHttp.ts", import.meta.url).href)};

const fetchVersion = () => fetch(${JSON.stringify(origin)}).then((response) => response.text(), (error) => error.cause.code);
console.log(await fetchVersion());
trustSystemCertificates(${store});
console.log(await fetchVersion());
`,
            ],
            { SSL_CERT_FILE: systemStore, NODE_OPTIONS: undefined, NODE_USE_SYSTEM_CA: undefined },
          );
          expect(child.exitCode, child.stderr).toBe(0);
          expect(child.stdout.trim().split("\n")).toEqual([
            "DEPTH_ZERO_SELF_SIGNED_CERT",
            expect.stringMatching(version),
          ]);
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    );
  }
});

describe("trustSystemCertificates OS roots", () => {
  const store = (initial: Array<string>, system: Array<string>) => {
    let defaults = initial;
    return {
      defaults: () => defaults,
      getCACertificates: (type?: "default" | "system" | "bundled" | "extra") =>
        type === "system" ? system : type === "extra" ? [] : defaults,
      setDefaultCACertificates: (certificates: ReadonlyArray<string | NodeJS.ArrayBufferView>) => {
        defaults = certificates.map(String);
      },
    };
  };

  it("adds roots only the OS trusts, such as a Keychain proxy CA, to the default set", () => {
    const tls = store(["bundled"], ["bundled", TEST_CERT]);
    trustSystemCertificates(tls);
    expect(tls.defaults()).toEqual(["bundled", TEST_CERT]);
    trustSystemCertificates(tls);
    expect(tls.defaults()).toEqual(["bundled", TEST_CERT]);

    // With --use-openssl-ca the default roots cannot be listed, so they are left alone.
    const openssl = store([], [TEST_CERT]);
    trustSystemCertificates(openssl);
    expect(openssl.defaults()).toEqual([]);
  });
});
