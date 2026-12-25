import { describe, expect, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

import { FakeWebSocket } from "../testkit/FakeHost.ts";
import * as Story from "../testkit/story/Story.ts";

const countOpenSockets = (sockets: ReadonlyArray<FakeWebSocket>) =>
  sockets.filter(
    (s) => s.readyState === FakeWebSocket.OPEN || s.readyState === FakeWebSocket.CONNECTING,
  ).length;

const measureTimeUntil = <E>(waiter: Effect.Effect<void, E>, stepMs: number, maxSteps: number) =>
  Effect.gen(function* () {
    const start = yield* Clock.currentTimeMillis;
    const fiber = yield* waiter.pipe(
      Effect.andThen(Clock.currentTimeMillis),
      Effect.forkScoped({ startImmediately: true }),
    );
    for (let i = 0; i < maxSteps && fiber.pollUnsafe() === undefined; i += 1) {
      yield* TestClock.adjust(`${stepMs} millis`);
    }
    if (fiber.pollUnsafe() === undefined) {
      yield* Fiber.interrupt(fiber);
      return yield* Effect.die(
        new Error(`measureTimeUntil exceeded virtual budget of ${stepMs * maxSteps} ms`),
      );
    }
    const doneAt = yield* Fiber.join(fiber);
    return doneAt - start;
  });

const measureMobileLongResumeDeadSocket = Effect.fn("routingBenchmark.mobileLongResume")(
  function* () {
    const lanOrigin = "http://192.168.1.75:3773";
    const box = Story.Host.define("bench-mobile-resume", {
      label: "Mobile Resume Box",
      httpBaseUrl: lanOrigin,
    });

    let resumeMs = 0;
    let openSocketsAfter = 0;

    yield* Story.make({ name: "bench-mobile-long-resume", hosts: [box] })(
      Story.Client.registerBearer(box, { httpBaseUrl: lanOrigin }),
      Story.Client.awaitConnected(box, { minGeneration: 1 }),
      Story.do(
        "kill live socket silently, fire application-active-long, measure recovery ms + socket disposal",
        (state) =>
          Effect.gen(function* () {
            const host = state.host(box);
            // Simulate OS killing the suspended socket silently while the host itself is reachable.
            host.setProbeBehavior({ mode: "silent" });
            host.endpointBehavior(lanOrigin).suppressPong = true;
            yield* state.platform.emitWakeup("application-active-long");
            resumeMs = yield* measureTimeUntil(
              state
                .awaitState(box.environmentId, (s) => s.phase === "connected" && s.generation >= 2)
                .pipe(Effect.asVoid),
              50,
              100,
            );
            yield* TestClock.adjust("500 millis");
            openSocketsAfter = countOpenSockets(host.sockets);
          }),
      ),
    );

    return { resumeMs, openSocketsAfter };
  },
);

const measureReconnectPastSilentLan = Effect.fn("routingBenchmark.reconnectPastSilentLan")(
  function* () {
    const lanOrigin = "http://192.168.1.60:3773";
    const tailnetOrigin = "http://100.101.102.60:3773";
    const box = Story.Host.define("bench-silent-lan", {
      label: "Firewalled Box",
      httpBaseUrl: lanOrigin,
      aliasOrigins: [tailnetOrigin],
    });

    let silentLanMs = 0;

    yield* Story.make({ name: "bench-reconnect-past-silent-lan", hosts: [box] })(
      Story.Client.registerBearer(box, {
        httpBaseUrl: lanOrigin,
        connectionId: "bearer:lan-60",
      }),
      Story.Client.registerBearer(box, {
        httpBaseUrl: tailnetOrigin,
        connectionId: "bearer:tailnet-60",
      }),
      Story.Client.awaitConnected(box, { minGeneration: 1 }),
      Story.do("keep a LAN just behind the tailnet, then reconnect once it is silent", (state) =>
        Effect.gen(function* () {
          const host = state.host(box);
          const lan = host.endpointBehavior(lanOrigin);
          const reconnect = Effect.fnUntraced(function* (generation: number) {
            // An older session is stable, so losing it does not cool its route down.
            yield* TestClock.adjust("31 seconds");
            for (const socket of host.sockets) {
              if (socket.readyState === FakeWebSocket.OPEN) socket.close(1012);
            }
            yield* state.platform.emitWakeup("application-active-long");
            return yield* measureTimeUntil(
              state
                .awaitState(
                  box.environmentId,
                  (s) => s.phase === "connected" && s.generation >= generation,
                )
                .pipe(Effect.asVoid),
              10,
              200,
            );
          });
          host.endpointBehavior(tailnetOrigin).httpDelay = "100 millis";
          lan.httpDelay = "160 millis";
          yield* reconnect(2);
          expect((yield* state.currentPrepared(box.environmentId))?.httpBaseUrl).toContain(
            lanOrigin,
          );

          lan.httpSilent = true;
          silentLanMs = yield* reconnect(3);
          expect((yield* state.currentPrepared(box.environmentId))?.httpBaseUrl).toContain(
            tailnetOrigin,
          );
        }),
      ),
    );

    return silentLanMs;
  },
);

describe("mobile connection recovery", () => {
  it.effect("replaces a dead socket after a long suspension", () =>
    Effect.gen(function* () {
      const { resumeMs, openSocketsAfter } = yield* measureMobileLongResumeDeadSocket();
      expect(resumeMs).toBeLessThanOrEqual(1500);
      expect(openSocketsAfter).toBeLessThanOrEqual(1);
    }),
  );

  it.effect("reconnects past a silent LAN route to an answering tailnet route", () =>
    Effect.gen(function* () {
      const silentLanMs = yield* measureReconnectPastSilentLan();
      expect(silentLanMs).toBeLessThanOrEqual(500);
    }),
  );
});
