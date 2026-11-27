import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { SpawnExecutableResolution } from "@drgloo/shared/shell";

import { cursorOriginLookupUnavailable } from "./cursorOriginLookup.ts";

it.effect("skips lookup only for Cursor Origin when its CLI is missing", () =>
  Effect.gen(function* () {
    const onPath = (command: string) => (command === "origin" ? undefined : `/bin/${command}`);
    assert.isTrue(
      yield* cursorOriginLookupUnavailable("cursor-origin").pipe(
        Effect.provideService(SpawnExecutableResolution, onPath),
      ),
    );
    assert.isFalse(
      yield* cursorOriginLookupUnavailable("github").pipe(
        Effect.provideService(SpawnExecutableResolution, onPath),
      ),
    );
    assert.isFalse(
      yield* cursorOriginLookupUnavailable(undefined).pipe(
        Effect.provideService(SpawnExecutableResolution, onPath),
      ),
    );
  }),
);

it.effect("allows Cursor Origin lookup when the CLI is on PATH", () =>
  Effect.gen(function* () {
    assert.isFalse(
      yield* cursorOriginLookupUnavailable("cursor-origin").pipe(
        Effect.provideService(SpawnExecutableResolution, () => "/usr/local/bin/origin"),
      ),
    );
  }),
);
