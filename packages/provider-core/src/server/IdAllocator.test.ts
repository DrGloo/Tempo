import { assert, it as effectIt } from "@effect/vitest";
import { CommandId, ProviderDriverKind, ProviderSessionId, ThreadId } from "@drgloo/contracts";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { describe, expect, it } from "vite-plus/test";

import * as IdAllocator from "./IdAllocator.ts";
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
  }).pipe(Effect.provide(IdAllocator.layer)),
);
