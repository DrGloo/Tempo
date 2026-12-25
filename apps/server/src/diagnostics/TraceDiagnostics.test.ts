import { assert, describe, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import * as TraceDiagnostics from "./TraceDiagnostics.ts";

function ns(ms: number): string {
  return String(BigInt(ms) * 1_000_000n);
}

function record(input: {
  readonly name: string;
  readonly traceId: string;
  readonly spanId: string;
  readonly startMs: number;
  readonly durationMs: number;
  readonly exit?: { readonly _tag: "Success" | "Failure" | "Interrupted"; readonly cause?: string };
  readonly events?: ReadonlyArray<unknown>;
}) {
  return JSON.stringify({
    type: "effect-span",
    name: input.name,
    traceId: input.traceId,
    spanId: input.spanId,
    sampled: true,
    kind: "internal",
    startTimeUnixNano: ns(input.startMs),
    endTimeUnixNano: ns(input.startMs + input.durationMs),
    durationMs: input.durationMs,
    attributes: {},
    events: input.events ?? [],
    links: [],
    exit: input.exit ?? { _tag: "Success" },
  });
}

const traceFilePath = "/tmp/server.trace.ndjson";
const readAt = DateTime.makeUnsafe("2026-05-05T10:00:00.000Z");

function aggregateLines(lines: ReadonlyArray<string>) {
  const aggregator = TraceDiagnostics.makeTraceDiagnosticsAggregator();
  lines.forEach(aggregator.addLine);
  return aggregator.finish({
    traceFilePath,
    scannedFilePaths: TraceDiagnostics.toRotatedTracePaths(traceFilePath, 1),
    readAt,
  });
}

function readTraces(fileSystem: Partial<FileSystem.FileSystem>) {
  return TraceDiagnostics.readTraceDiagnostics({ traceFilePath, maxFiles: 1, readAt }).pipe(
    Effect.provide(TraceDiagnostics.layer.pipe(Layer.provide(FileSystem.layerNoop(fileSystem)))),
  );
}

describe("TraceDiagnostics", () => {
  it("includes browser failures and interruptions in diagnostics", () => {
    const diagnostics = aggregateLines(
      [
        { status: { code: "2", message: "Browser request failed" }, attributes: {} },
        { status: { code: "0" }, attributes: { "effect.fiber.interrupted": true } },
        { status: { code: "1", message: "Interrupted" }, attributes: {} },
        { status: { code: "1" }, attributes: {} },
      ].map((outcome, index) =>
        JSON.stringify({
          type: "otlp-span",
          name: "browser.request",
          traceId: `trace-${index}`,
          spanId: `span-${index}`,
          startTimeUnixNano: ns(index * 100),
          endTimeUnixNano: ns(index * 100 + 10),
          durationMs: 10,
          ...outcome,
        }),
      ),
    );

    assert.equal(diagnostics.recordCount, 4);
    assert.equal(diagnostics.failureCount, 1);
    assert.equal(diagnostics.interruptionCount, 2);
    assert.equal(diagnostics.topSpansByCount[0]?.failureCount, 1);
    assert.equal(diagnostics.commonFailures[0]?.cause, "Browser request failed");
    assert.equal(diagnostics.latestFailures[0]?.cause, "Browser request failed");
  });

  it("does not count an open subscription's lifetime as a slow span", () => {
    // Shapes recorded from a real server trace: a subscription span lasts as long as the client watches.
    const subscriptionLifetimeMs = 90_000;
    const diagnostics = aggregateLines([
      record({
        name: "git.status",
        traceId: "trace-git",
        spanId: "span-git",
        startMs: 0,
        durationMs: 1_500,
      }),
      JSON.stringify({
        type: "effect-span",
        name: "ws.rpc.subscribeVcsStatus",
        traceId: "trace-sub",
        spanId: "span-ws",
        kind: "internal",
        startTimeUnixNano: ns(0),
        endTimeUnixNano: ns(subscriptionLifetimeMs),
        durationMs: subscriptionLifetimeMs,
        attributes: { "rpc.system": "effect-rpc", "rpc.method": "subscribeVcsStatus" },
        exit: {
          _tag: "Interrupted",
          cause: "InterruptError: All fibers interrupted without error",
        },
      }),
      JSON.stringify({
        type: "otlp-span",
        name: "subscribeVcsStatus",
        traceId: "trace-sub",
        spanId: "span-client",
        kind: "client",
        startTimeUnixNano: ns(0),
        endTimeUnixNano: ns(subscriptionLifetimeMs),
        durationMs: subscriptionLifetimeMs,
        attributes: { "rpc.method": "subscribeVcsStatus", "effect.fiber.interrupted": true },
        status: { code: "0" },
      }),
      JSON.stringify({
        type: "otlp-span",
        name: "EnvironmentRpc.subscribe",
        traceId: "trace-sub",
        spanId: "span-env",
        kind: "internal",
        startTimeUnixNano: ns(0),
        endTimeUnixNano: ns(subscriptionLifetimeMs),
        durationMs: subscriptionLifetimeMs,
        attributes: { "rpc.method": "subscribeVcsStatus", "effect.fiber.interrupted": true },
        status: { code: "0" },
      }),
    ]);

    assert.equal(diagnostics.slowSpanCount, 1);
  });

  it.effect("aggregates failures, slow spans, log levels, and parse errors", () =>
    Effect.sync(() => {
      const diagnostics = aggregateLines([
        record({
          name: "server.getConfig",
          traceId: "trace-a",
          spanId: "span-a",
          startMs: 1_000,
          durationMs: 50,
        }),
        "not-json",
        record({
          name: "orchestration.dispatch",
          traceId: "trace-b",
          spanId: "span-b",
          startMs: 2_000,
          durationMs: 1_500,
          exit: { _tag: "Failure", cause: "Provider crashed" },
          events: [
            {
              name: "provider failed",
              timeUnixNano: ns(3_400),
              attributes: { "effect.logLevel": "Error" },
            },
          ],
        }),
        record({
          name: "orchestration.dispatch",
          traceId: "trace-c",
          spanId: "span-c",
          startMs: 4_000,
          durationMs: 250,
          exit: { _tag: "Failure", cause: "Provider crashed" },
        }),
        record({
          name: "git.status",
          traceId: "trace-d",
          spanId: "span-d",
          startMs: 5_000,
          durationMs: 25,
          exit: { _tag: "Interrupted", cause: "Interrupted" },
          events: [
            {
              name: "status delayed",
              timeUnixNano: ns(5_010),
              attributes: { "effect.logLevel": "Warning" },
            },
          ],
        }),
      ]);

      assert.equal(diagnostics.recordCount, 4);
      assert.equal(DateTime.formatIso(diagnostics.readAt), "2026-05-05T10:00:00.000Z");
      assert.equal(
        Option.match(diagnostics.firstSpanAt, {
          onNone: () => null,
          onSome: DateTime.formatIso,
        }),
        "1970-01-01T00:00:01.000Z",
      );
      assert.equal(
        Option.match(diagnostics.lastSpanAt, {
          onNone: () => null,
          onSome: DateTime.formatIso,
        }),
        "1970-01-01T00:00:05.025Z",
      );
      assert.equal(diagnostics.parseErrorCount, 1);
      assert.equal(diagnostics.failureCount, 2);
      assert.equal(diagnostics.interruptionCount, 1);
      assert.equal(diagnostics.slowSpanCount, 1);
      assert.equal(diagnostics.logLevelCounts.Error, 1);
      assert.equal(diagnostics.logLevelCounts.Warning, 1);
      assert.equal(diagnostics.commonFailures[0]?.name, "orchestration.dispatch");
      assert.equal(diagnostics.commonFailures[0]?.count, 2);
      assert.equal(diagnostics.latestFailures[0]?.traceId, "trace-c");
      assert.equal(diagnostics.slowestSpans[0]?.traceId, "trace-b");
      assert.equal(diagnostics.latestWarningAndErrorLogs[0]?.message, "status delayed");
      assert.equal(diagnostics.topSpansByCount[0]?.name, "orchestration.dispatch");
    }),
  );

  it.effect("streams rotated files into the same result as reading them whole", () =>
    Effect.gen(function* () {
      const files = new Map([
        [
          `${traceFilePath}.1`,
          [
            record({
              name: "server.getConfig",
              traceId: "trace-a",
              spanId: "span-a",
              startMs: 1_000,
              durationMs: 50,
            }),
            "not-json",
            record({
              name: "orchestration.dispatch",
              traceId: "trace-b",
              spanId: "span-b",
              startMs: 2_000,
              durationMs: 1_500,
              exit: { _tag: "Failure", cause: "Provider crashed: café 🔥" },
            }),
            "",
          ].join("\r\n"),
        ],
        [
          traceFilePath,
          [
            record({
              name: "git.status",
              traceId: "trace-c",
              spanId: "span-c",
              startMs: 3_000,
              durationMs: 25,
              exit: { _tag: "Interrupted", cause: "Interrupted" },
              events: [
                {
                  name: "status delayed ⏳",
                  timeUnixNano: ns(3_010),
                  attributes: { "effect.logLevel": "Warning" },
                },
              ],
            }),
            "",
            record({
              name: "orchestration.dispatch",
              traceId: "trace-d",
              spanId: "span-d",
              startMs: 4_000,
              durationMs: 250,
              exit: { _tag: "Failure", cause: "Provider crashed: café 🔥" },
            }),
          ].join("\n"),
        ],
      ]);
      const encoder = new TextEncoder();

      const diagnostics = yield* readTraces({
        stream: (path) =>
          Stream.fromIterable(
            Array.from(encoder.encode(files.get(path)), (byte) => Uint8Array.of(byte)),
          ),
      });

      assert.equal(diagnostics.recordCount, 4);
      assert.deepStrictEqual(
        diagnostics,
        aggregateLines([...files.values()].flatMap((text) => text.split(/\r?\n/))),
      );
    }),
  );

  it.effect("keeps unix-nano edge cases and slow-span ties", () =>
    Effect.sync(() => {
      const span = (spanId: string, start: string, end: string, durationMs = 1) =>
        JSON.stringify({
          name: "a",
          traceId: "t",
          spanId,
          startTimeUnixNano: start,
          endTimeUnixNano: end,
          durationMs,
        });
      const iso = (value: Option.Option<DateTime.Utc>) =>
        Option.match(value, { onNone: () => null, onSome: DateTime.formatIso });
      const diagnostics = aggregateLines([
        span("zero", "0", "1999999"),
        span("signed", "-1500000", "-1500000"),
        span("bad-start", "12a", "5000000"),
        span("max", "8640000000000000999999", "8640000000000000999999"),
        span("too-late", "0", "8640000000000001000000"),
        span("bad-end", "0", "1e9"),
        ...Array.from({ length: 11 }, (_, index) => span(`tie-${index}`, "0", "1000000", 7)),
      ]);

      assert.equal(diagnostics.recordCount, 15);
      assert.equal(diagnostics.parseErrorCount, 2);
      assert.equal(iso(diagnostics.firstSpanAt), "1969-12-31T23:59:59.999Z");
      assert.equal(iso(diagnostics.lastSpanAt), "+275760-09-13T00:00:00.000Z");
      assert.deepStrictEqual(
        diagnostics.slowestSpans.map((item) => item.spanId),
        Array.from({ length: 10 }, (_, index) => `tie-${index}`),
      );
    }),
  );
});
