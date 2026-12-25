import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import * as NodeURL from "node:url";
import * as NodeFS from "node:fs";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as Layer from "effect/Layer";
import { it } from "@effect/vitest";
import { describe, expect } from "vite-plus/test";
import * as AcpSessionRuntime from "@drgloo/provider-acp/server/AcpSessionRuntime";
import type * as EffectAcpProtocol from "effect-acp/protocol";

const isPromptStarted = (event: AcpSessionRuntime.AcpSessionRequestLogEvent) =>
  event.method === "session/prompt" && event.status === "started";

const isOutgoing = (tag: string) => (event: EffectAcpProtocol.AcpProtocolLogEvent) =>
  event.direction === "outgoing" &&
  event.stage === "decoded" &&
  typeof event.payload === "object" &&
  event.payload !== null &&
  Reflect.get(event.payload, "tag") === tag;

// The methods the mock agent read, in order, keeping only the given ones.
const readReceived = (requestLogPath: string, methods: ReadonlyArray<string>) =>
  NodeFS.readFileSync(requestLogPath, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => (JSON.parse(line) as { readonly method?: string }).method)
    .filter((method) => method !== undefined && methods.includes(method));

const __dirname = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
const mockAgentPath = NodePath.join(__dirname, "../../../scripts/acp-mock-agent.ts");
const mockRuntimeOptions = {
  spawn: { command: process.execPath, args: [mockAgentPath] },
  cwd: process.cwd(),
  clientInfo: { name: "tempo-test", version: "0.0.0" },
  authMethodId: "test",
} satisfies AcpSessionRuntime.AcpSessionRuntimeOptions;

describe("AcpSessionRuntime cancel ordering", () => {
  it.effect("sends a cancel after the cancel timeout when its prompt never goes out", () =>
    Effect.gen(function* () {
      const runtime = yield* AcpSessionRuntime.make({
        ...mockRuntimeOptions,
        interruptPromptOnCancel: false,
        cancelTimeout: "5 seconds",
        requestLogger: (event) => (isPromptStarted(event) ? Effect.never : Effect.void),
      });
      yield* runtime.start();
      const dispatched = yield* Deferred.make<void>();
      yield* runtime
        .prompt({ prompt: [{ type: "text", text: "first" }] }, { dispatched })
        .pipe(Effect.forkChild);
      yield* Deferred.await(dispatched);
      const cancel = yield* runtime.cancel.pipe(Effect.forkChild({ startImmediately: true }));
      yield* TestClock.adjust("5 seconds");
      yield* Fiber.join(cancel);
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  );

  it.effect(
    "sends a cancel before the next prompt when the prompt it waited for never went out",
    () =>
      Effect.gen(function* () {
        const tempDir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "acp-runtime-"));
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => NodeFS.rmSync(tempDir, { recursive: true, force: true })),
        );
        const requestLogPath = NodePath.join(tempDir, "requests.ndjson");
        let promptsStarted = 0;
        const runtime = yield* AcpSessionRuntime.make({
          ...mockRuntimeOptions,
          spawn: {
            ...mockRuntimeOptions.spawn,
            env: { TEMPO_ACP_REQUEST_LOG_PATH: requestLogPath },
          },
          interruptPromptOnCancel: false,
          // The cancel spends a test-clock second in its outgoing record, the window in which the
          // next prompt could overtake it.
          protocolLogging: {
            logOutgoing: true,
            logger: (event) =>
              isOutgoing("session/cancel")(event) ? Effect.sleep("1 second") : Effect.void,
          },
          requestLogger: (event) =>
            isPromptStarted(event) && promptsStarted++ === 0 ? Effect.never : Effect.void,
        });
        yield* runtime.getEvents().pipe(
          Stream.runForEach((event) =>
            event._tag === "EventStreamBarrier"
              ? Deferred.succeed(event.acknowledge, undefined)
              : Effect.void,
          ),
          Effect.forkChild,
        );
        yield* runtime.start();
        const dispatched = yield* Deferred.make<void>();
        const first = yield* runtime
          .prompt({ prompt: [{ type: "text", text: "first" }] }, { dispatched })
          .pipe(Effect.forkChild);
        yield* Deferred.await(dispatched);
        const cancel = yield* runtime.cancel.pipe(Effect.forkChild({ startImmediately: true }));
        const next = yield* runtime
          .prompt({ prompt: [{ type: "text", text: "next" }] })
          .pipe(Effect.forkChild);
        // The first prompt ends before it is queued, which releases the cancel's wait.
        yield* Effect.sleep("1 second").pipe(
          Effect.andThen(Fiber.interrupt(first)),
          Effect.forkChild,
        );
        yield* TestClock.adjust("1 second");
        yield* TestClock.adjust("1 second");
        yield* Fiber.join(cancel);
        yield* Fiber.join(next);
        expect(readReceived(requestLogPath, ["session/prompt", "session/cancel"])).toEqual([
          "session/cancel",
          "session/prompt",
        ]);
      }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  );
});
