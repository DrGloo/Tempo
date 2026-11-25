import * as Cache from "effect/Cache";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import * as Ref from "effect/Ref";

import * as ClaudeResetCredits from "../claudeResetCredits.ts";
import type { ClaudeCapabilitiesProbe } from "../ClaudeProvider.ts";

const CAPABILITIES_PROBE_TTL = Duration.minutes(5);

const withoutUsage = (capabilities: ClaudeCapabilitiesProbe): ClaudeCapabilitiesProbe => {
  const result = { ...capabilities };
  delete result.usage;
  return result;
};

/**
 * Per-instance capabilities cache, keyed on binary + resolved HOME + signed-in account so
 * account-specific probes never share auth metadata across instances or logins.
 * A transient miss may reuse the last probe of the same account once, but its usage windows keep their age.
 */
export const makeClaudeCapabilitiesCache = Effect.fn("makeClaudeCapabilitiesCache")(function* <
  E,
>(input: {
  readonly probe: Effect.Effect<ClaudeCapabilitiesProbe, E, FileSystem.FileSystem | Path.Path>;
  readonly accountConfigPath: string;
  readonly baseKey: string;
  readonly onFresh: (capabilities: ClaudeCapabilitiesProbe) => Effect.Effect<void>;
  readonly onSettled: Effect.Effect<void>;
}) {
  const services = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
  const account = ClaudeResetCredits.readClaudeAccountFingerprint(input.accountConfigPath);
  const lastGood = yield* Ref.make<
    { readonly capabilities: ClaudeCapabilitiesProbe; readonly account: string } | undefined
  >(undefined);
  const cache = yield* Cache.makeWith(
    () =>
      input.probe.pipe(
        Effect.flatMap((capabilities) =>
          Effect.all([
            ClaudeResetCredits.readClaudeOrganizationId(input.accountConfigPath),
            account,
          ]).pipe(
            Effect.map(([workspaceId, probedAccount]) => ({
              _tag: "fresh" as const,
              account: probedAccount,
              capabilities:
                workspaceId === undefined ? capabilities : { ...capabilities, workspaceId },
            })),
          ),
        ),
        Effect.tap((fresh) =>
          Ref.set(lastGood, { capabilities: fresh.capabilities, account: fresh.account }).pipe(
            Effect.andThen(input.onFresh(fresh.capabilities)),
          ),
        ),
        Effect.ensuring(input.onSettled),
        Effect.catch((error) =>
          Ref.getAndSet(lastGood, undefined).pipe(
            Effect.flatMap((previous) =>
              previous === undefined
                ? Effect.fail(error)
                : account.pipe(
                    Effect.flatMap((current) =>
                      current === previous.account
                        ? Effect.succeed({
                            _tag: "fallback" as const,
                            capabilities: withoutUsage(previous.capabilities),
                          })
                        : Effect.fail(error),
                    ),
                  ),
            ),
          ),
        ),
        Effect.provideContext(services),
      ),
    {
      capacity: 1,
      timeToLive: (exit) =>
        // Only fresh usage earns the TTL; failures, fallbacks and usage-less probes retry.
        Exit.isSuccess(exit) &&
        exit.value._tag === "fresh" &&
        exit.value.capabilities.usage !== undefined
          ? CAPABILITIES_PROBE_TTL
          : Duration.zero,
    },
  );
  return {
    // A re-login keeps the binary and home, so the signed-in account must miss the cache too.
    resolve: account.pipe(
      Effect.provideContext(services),
      Effect.flatMap((current) => Cache.get(cache, `${input.baseKey}\0${current}`)),
      Effect.map((result) => result.capabilities),
    ),
    invalidateAll: Cache.invalidateAll(cache),
  };
});
