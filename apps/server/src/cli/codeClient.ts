import { AuthGrantScope } from "@drgloo/contracts/auth";
import {
  ORCHESTRATION_PROTOCOL_QUERY_PARAM,
  ORCHESTRATION_PROTOCOL_VERSION,
} from "@drgloo/contracts/environment";
import { WsRpcGroup } from "@drgloo/contracts/rpc";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as References from "effect/References";
import * as Runtime from "effect/Runtime";
import * as Schema from "effect/Schema";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as Socket from "effect/socket/Socket";
import { GlobalFlag } from "effect/cli";

import * as ServerConfig from "../config.ts";
import { mcpToolSession, type McpToolSession } from "../mcp/AcpMcpStdioBridge.ts";
import * as ProcessRunner from "../processRunner.ts";
import { readLiveServerRuntimeState } from "../serverRuntimeState.ts";
import * as AutomaticPort from "./automaticPort.ts";
import { resolveCliAuthConfig, resolveServerConfig } from "./config.ts";

const SERVER_START_TIMEOUT_MS = 20_000;
const SERVER_POLL_INTERVAL = Duration.millis(100);
const SOCKET_OPEN_TIMEOUT = Duration.seconds(10);

const noop = () => {};
const silentConsole: Console.Console = {
  assert: noop,
  clear: noop,
  count: noop,
  countReset: noop,
  debug: noop,
  dir: noop,
  dirxml: noop,
  error: noop,
  group: noop,
  groupCollapsed: noop,
  groupEnd: noop,
  info: noop,
  log: noop,
  table: noop,
  time: noop,
  timeEnd: noop,
  timeLog: noop,
  trace: noop,
  warn: noop,
};

export class CodeServerStartupError extends Schema.TaggedError<CodeServerStartupError>()(
  "CodeServerStartupError",
  { detail: Schema.String },
) {
  override readonly [Runtime.errorReported] = false;
  override get message(): string {
    return this.detail;
  }
}

export class CodeServerConnectionError extends Schema.TaggedError<CodeServerConnectionError>()(
  "CodeServerConnectionError",
  { origin: Schema.String, cause: Schema.Defect() },
) {
  override readonly [Runtime.errorReported] = false;
  override get message(): string {
    const reason = this.cause instanceof Error ? ` ${this.cause.message}` : "";
    return `Could not connect to the Tempo server at ${this.origin}.${reason}`;
  }
}

const makeCodeWsRpcClient = RpcClient.make(WsRpcGroup, { disableTracing: true });
export type CodeWsRpcClient = Effect.Success<typeof makeCodeWsRpcClient>;

export interface CodeServerConnection {
  readonly origin: string;
  readonly autoStarted: boolean;
  readonly rpc: CodeWsRpcClient;
  readonly mcp: McpToolSession;
}

function toWebSocketUrl(origin: string, wsTicket: string): string {
  const url = new URL("/ws", origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set(ORCHESTRATION_PROTOCOL_QUERY_PARAM, String(ORCHESTRATION_PROTOCOL_VERSION));
  url.searchParams.set("wsTicket", wsTicket);
  return url.href;
}

const waitForLiveServer = Effect.fn("cli.code.waitForLiveServer")(function* <A, E>(
  runtimeStatePath: string,
  serverFiber: Fiber.Fiber<A, E>,
) {
  const deadline = (yield* Clock.currentTimeMillis) + SERVER_START_TIMEOUT_MS;
  while ((yield* Clock.currentTimeMillis) < deadline) {
    const exit = serverFiber.pollUnsafe();
    if (exit !== undefined) {
      return yield* new CodeServerStartupError({
        detail: `Auto-started Tempo server exited before becoming ready: ${String(exit)}`,
      });
    }
    const state = yield* readLiveServerRuntimeState(runtimeStatePath);
    if (Option.isSome(state)) {
      return state.value.origin;
    }
    yield* Effect.sleep(SERVER_POLL_INTERVAL);
  }
  return yield* new CodeServerStartupError({
    detail: "Timed out waiting for the local Tempo server to start.",
  });
});

// A closed terminal sends SIGHUP, which would otherwise kill the process with its sessions live.
const interruptOnHangup = Effect.callback<never>((resume) => {
  const onHangup = () => resume(Effect.interrupt);
  process.once("SIGHUP", onHangup);
  return Effect.sync(() => {
    process.off("SIGHUP", onHangup);
  });
});

/**
 * Connects to an already-running Tempo server for `baseDir`, or auto-starts a
 * quiet local headless server scoped to the lifetime of this CLI session.
 */
export const withCodeServerConnection = Effect.fn("cli.code.withCodeServerConnection")(function* <
  A,
  E,
  R,
>(
  flags: {
    readonly baseDir: Option.Option<string>;
    readonly noAutoStart?: boolean | undefined;
  },
  run: (connection: CodeServerConnection) => Effect.Effect<A, E, R>,
) {
  const logLevel = yield* GlobalFlag.LogLevel;
  const authConfig = yield* resolveCliAuthConfig(flags, logLevel, { quietLogs: true });

  return yield* Effect.scoped(
    Effect.gen(function* () {
      const existing = yield* readLiveServerRuntimeState(authConfig.serverRuntimeStatePath);
      let origin: string;
      let autoStarted = false;

      if (Option.isSome(existing)) {
        origin = existing.value.origin;
      } else {
        if (flags.noAutoStart === true) {
          return yield* new CodeServerStartupError({
            detail: `No running Tempo server uses ${authConfig.baseDir}. Start Tempo or omit --no-auto-start.`,
          });
        }
        const { runServer } = yield* Effect.promise(() => import("../serverStartup.ts"));
        const selectAutomaticPort = yield* AutomaticPort.make.pipe(
          Effect.provide(ProcessRunner.layer),
        );
        const embeddedConfig = yield* resolveServerConfig(
          {
            mode: Option.none(),
            port: Option.none(),
            host: Option.some("127.0.0.1"),
            baseDir: flags.baseDir,
            cwd: Option.none(),
            devUrl: Option.none(),
            noBrowser: Option.some(true),
            bootstrapFd: Option.none(),
            autoBootstrapProjectFromCwd: Option.none(),
            logWebSocketEvents: Option.none(),
            // A CLI session's private server is never published, whatever the environment says.
            tailscaleServeEnabled: Option.some(false),
            tailscaleServePort: Option.none(),
            lan: Option.none(),
          },
          Option.some("Error"),
          {
            startupPresentation: "headless",
            forceAutoBootstrapProjectFromCwd: false,
            selectAutomaticPort,
          },
        );
        const serverFiber = yield* runServer.pipe(
          Effect.provideService(ServerConfig.ServerConfig, embeddedConfig),
          Effect.provideService(Console.Console, silentConsole),
          Effect.provideService(References.MinimumLogLevel, "Error"),
          Effect.forkScoped,
        );
        origin = yield* waitForLiveServer(embeddedConfig.serverRuntimeStatePath, serverFiber);
        autoStarted = true;
      }

      // Loads the database code, which help never needs.
      const EnvironmentAuth = yield* Effect.promise(() => import("../auth/EnvironmentAuth.ts"));
      const authLayer = EnvironmentAuth.layerRuntime.pipe(
        Layer.provide(ServerConfig.layer(authConfig)),
        Layer.provide(Layer.succeed(References.MinimumLogLevel, "Error")),
      );

      const authContext = yield* Layer.build(authLayer).pipe(
        Effect.catchTags({
          ServerOwnsDatabaseError: (error) =>
            Effect.fail(
              new CodeServerStartupError({
                detail: `${error.message}\nTo run this dev CLI against an isolated Tempo home without affecting your running server, pass --base-dir <path> (for example: --base-dir /tmp/tempo-code-dev).`,
              }),
            ),
        }),
      );

      return yield* Effect.scoped(
        Effect.gen(function* () {
          const environmentAuth = yield* EnvironmentAuth.EnvironmentAuth;
          const rpcSession = yield* Effect.acquireRelease(
            environmentAuth.issueSession({
              scopes: [...AuthGrantScope.literals],
              subject: "cli",
              label: "tempo code cli",
            }),
            ({ sessionId }) =>
              environmentAuth.revokeSession(sessionId).pipe(Effect.ignore({ log: true })),
          );
          const wsTicket = yield* environmentAuth.issueWebSocketTicket(
            { sessionId: rpcSession.sessionId },
            { use: "rpc" },
          );

          const mcpSessionGrant = yield* Effect.acquireRelease(
            environmentAuth.issueMcpClientSession({
              label: "tempo code cli",
              access: "full-access",
              peerLink: false,
              client: { deviceType: "bot" },
            }),
            ({ sessionId }) =>
              environmentAuth.revokeSession(sessionId).pipe(Effect.ignore({ log: true })),
          );

          const wsUrl = toWebSocketUrl(origin, Redacted.value(wsTicket.ticket));
          const protocolLayer = RpcClient.layerProtocolSocket({
            retryTransientErrors: false,
          }).pipe(
            Layer.provide(Socket.layerWebSocket(wsUrl, { openTimeout: SOCKET_OPEN_TIMEOUT })),
            Layer.provide(Socket.layerWebSocketConstructorGlobal),
            Layer.provide(RpcSerialization.layerJson),
          );

          const protocolContext = yield* Layer.build(protocolLayer).pipe(
            Effect.mapError((cause) => new CodeServerConnectionError({ origin, cause })),
          );

          const rpc = yield* makeCodeWsRpcClient.pipe(
            Effect.provide(protocolContext),
            Effect.mapError((cause) => new CodeServerConnectionError({ origin, cause })),
          );

          const mcp = yield* mcpToolSession({
            endpoint: new URL("/mcp", origin).href,
            authorization: `Bearer ${mcpSessionGrant.token}`,
            clientName: "tempo-code-cli",
          }).pipe(Effect.mapError((cause) => new CodeServerConnectionError({ origin, cause })));

          return yield* run({ origin, autoStarted, rpc, mcp });
        }),
      ).pipe(Effect.provide(authContext));
    }),
  ).pipe(
    Effect.provideService(References.MinimumLogLevel, "Error"),
    Effect.raceFirst(interruptOnHangup),
  );
});
