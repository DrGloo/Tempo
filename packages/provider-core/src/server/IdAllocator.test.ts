import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import * as IdAllocator from "./IdAllocator.ts";
import { assert, it, it as effectIt } from "@effect/vitest";
import { CommandId, ProviderSessionId, ThreadId } from "@drgloo/contracts/baseSchemas";
import { ProviderDriverKind } from "@drgloo/contracts/providerInstance";
import { describe, expect } from "vite-plus/test";
import { derive } from "./IdAllocator.ts";

const driver = ProviderDriverKind.make("pi");

describe("derive", () => {
  it("keeps short native ids readable", () => {
    expect(derive.turnItemFromProviderItem({ driver, nativeItemId: "toolu_01:a" })).toBe(
      "turn-item:provider:pi:native-item:toolu_01%3Aa",
    );
  });

  it("bounds ids whose native id nests other derived ids", () => {
    let nativeTurnId = "thread:mcp:5cc1c9be-1008-4823-b885-1612cfee6db4";
    for (let depth = 0; depth < 4; depth++) {
      nativeTurnId = `${derive.providerTurn({ driver, nativeTurnId })}:attempt:1`;
    }
    const turnId = derive.providerTurn({ driver, nativeTurnId });
    const itemId = derive.turnItemFromProviderItem({ driver, nativeItemId: `${turnId}:m1:c0` });

    expect(turnId.length).toBeLessThan(100);
    expect(itemId.length).toBeLessThan(150);
    expect(derive.providerTurn({ driver, nativeTurnId })).toBe(turnId);
    expect(derive.providerTurn({ driver, nativeTurnId: `${nativeTurnId}x` })).not.toBe(turnId);
  });
});

const EVENT_UUID_V7 = /^event:[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

it("keeps recovery keys stable and separates new attempts, roots and provider threads", () => {
  const { derive } = IdAllocator;
  const driver = ProviderDriverKind.make("replay");
  const threadId = ThreadId.make(`thread:provider:${"a".repeat(200)}`);
  const runId = derive.run({ threadId, ordinal: 1 });
  assert.equal(runId, `run:thread:${encodeURIComponent(threadId)}:ordinal:1`);
  const nativeThreadId = `pending:${runId}`;
  assert.equal(
    derive.providerThread({ driver, nativeThreadId }),
    `provider-thread:provider:replay:native-thread:${encodeURIComponent(nativeThreadId)}`,
  );

  const nextRunId = derive.run({ threadId, ordinal: 2 });
  const attempts = [
    derive.runAttempt({ runId, attemptOrdinal: 1 }),
    derive.runAttempt({ runId, attemptOrdinal: 2 }),
    derive.runAttempt({ runId: nextRunId, attemptOrdinal: 1 }),
  ];
  const ids = [
    ...attempts,
    ...attempts.map((attemptId) => derive.pendingProviderThread({ driver, attemptId })),
    derive.rootNode({ runId }),
    derive.rootNodeAttempt({ runId, attemptOrdinal: 2 }),
    derive.rootNodeAttempt({ runId, attemptOrdinal: 3 }),
    derive.rootNode({ runId: nextRunId }),
  ];
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.isAtMost(id.length, 40);
});

effectIt.effect("allocates compact monotonic UUIDv7 event ids across contexts", () =>
  Effect.gen(function* () {
    const ids = yield* IdAllocator.IdAllocatorV2;
    const allocate = ids.allocate.event({
      threadId: ThreadId.make("thread:z"),
      commandId: CommandId.make("command:z"),
      providerSessionId: ProviderSessionId.make("provider-session:z"),
    });

    const first = yield* allocate;
    const second = yield* allocate;
    yield* TestClock.adjust("1 millis");
    const third = yield* ids.allocate.event({
      threadId: ThreadId.make("thread:a"),
    });

    assert.match(first, EVENT_UUID_V7);
    assert.isTrue(first < second && second < third);
  }).pipe(Effect.provide(IdAllocator.layer.pipe(Layer.provide(NodeCrypto.layerSecureRandom)))),
);
