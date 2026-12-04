import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import type { ClaudeCapabilitiesProbe } from "../ClaudeProvider.ts";
import { makeClaudeCapabilitiesCache } from "./ClaudeCapabilitiesCache.ts";

const probeFor = (email: string): ClaudeCapabilitiesProbe => ({
  email,
  subscriptionType: "max",
  tokenSource: "oauth",
  apiKeySource: undefined,
  apiProvider: "firstParty",
  slashCommands: [],
  usage: {
    rate_limits_available: false,
    rate_limits: null,
    subscription_type: null,
  },
});

const signIn = (accountConfigPath: string, organizationUuid: string, accountUuid: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.writeFileString(
      accountConfigPath,
      JSON.stringify({ oauthAccount: { organizationUuid, accountUuid } }),
    );
  });

const makeHarness = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const accountConfigPath = path.join(yield* fs.makeTempDirectoryScoped(), ".claude.json");
  const signedIn = { email: "a@example.com" };
  const probes: Array<string> = [];
  let failNext = false;
  const cache = yield* makeClaudeCapabilitiesCache({
    probe: Effect.suspend(() => {
      if (failNext) return Effect.fail("probe failed" as const);
      probes.push(signedIn.email);
      return Effect.succeed(probeFor(signedIn.email));
    }),
    accountConfigPath,
    baseKey: "claude\0/home\0",
    onFresh: () => Effect.void,
    onSettled: Effect.void,
  });
  return {
    accountConfigPath,
    signedIn,
    probes,
    cache,
    failNextProbe: () => {
      failNext = true;
    },
  };
});

it.layer(NodeServices.layer)("makeClaudeCapabilitiesCache", (it) => {
  // regression: upstream #29676 a re-login kept the old account's cached probe and limits
  it.effect("probes again when another account signs in to the same Claude home", () =>
    Effect.gen(function* () {
      const harness = yield* makeHarness;
      yield* signIn(harness.accountConfigPath, "org-1", "account-a");
      assert.equal((yield* harness.cache.resolve).email, "a@example.com");
      assert.equal((yield* harness.cache.resolve).email, "a@example.com");
      assert.deepEqual(harness.probes, ["a@example.com"]);

      harness.signedIn.email = "b@example.com";
      yield* signIn(harness.accountConfigPath, "org-1", "account-b");
      assert.equal((yield* harness.cache.resolve).email, "b@example.com");
      assert.deepEqual(harness.probes, ["a@example.com", "b@example.com"]);
    }).pipe(Effect.scoped),
  );

  it.effect("reuses the last probe after a failure only for the same account", () =>
    Effect.gen(function* () {
      const same = yield* makeHarness;
      yield* signIn(same.accountConfigPath, "org-1", "account-a");
      yield* same.cache.resolve;
      yield* same.cache.invalidateAll;
      same.failNextProbe();
      const fallback = yield* same.cache.resolve;
      assert.equal(fallback.email, "a@example.com");
      assert.isUndefined(fallback.usage);

      const other = yield* makeHarness;
      yield* signIn(other.accountConfigPath, "org-1", "account-a");
      yield* other.cache.resolve;
      other.failNextProbe();
      // Same organization, different person: the old account must not be shown.
      yield* signIn(other.accountConfigPath, "org-1", "account-b");
      assert.equal(yield* Effect.flip(other.cache.resolve), "probe failed");
    }).pipe(Effect.scoped),
  );
});
