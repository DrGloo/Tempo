import type { OtlpTraceRecord, TraceRecord, TraceSink } from "@drgloo/shared/observability";
import {
  keepRoutineSample,
  ROUTINE_ATTRIBUTE,
  SLOW_ROUTINE_SPAN_NANOS,
} from "@drgloo/shared/routineSpan";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

export class BrowserTraceCollector extends Context.Service<
  BrowserTraceCollector,
  {
    readonly record: (records: ReadonlyArray<TraceRecord>) => Effect.Effect<void>;
  }
>()("@drgloo/tempo/observability/BrowserTraceCollector") {}

/** The local file tracer's routine sampling, for client spans written into the trace file. */
const isDroppableRoutineClientRecord = (record: OtlpTraceRecord): boolean =>
  record.attributes[ROUTINE_ATTRIBUTE] === true &&
  record.status?.code === "0" &&
  record.attributes["effect.fiber.interrupted"] !== true &&
  record.events.length === 0 &&
  record.durationMs < Number(SLOW_ROUTINE_SPAN_NANOS) / 1_000_000 &&
  !keepRoutineSample(record.spanId);

/** @public */
export const make = (
  sink: TraceSink,
  options: { readonly sampleRoutineSpans: boolean } = { sampleRoutineSpans: false },
): BrowserTraceCollector["Service"] =>
  BrowserTraceCollector.of({
    record: Effect.fn("BrowserTraceCollector.record")(function (records) {
      return Effect.sync(() => {
        for (const record of records) {
          if (
            options.sampleRoutineSpans &&
            record.type === "otlp-span" &&
            isDroppableRoutineClientRecord(record)
          ) {
            continue;
          }
          sink.push(record);
        }
      });
    }),
  });

export const layer = (sink: TraceSink) => Layer.succeed(BrowserTraceCollector, make(sink));
