import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";

import * as GitHubCredentials from "./GitHubCredentials.ts";
import { envForRemoteUrl } from "./gitHttpsAuth.ts";

const credentials = (token: string | null) =>
  Layer.succeed(
    GitHubCredentials.GitHubCredentials,
    GitHubCredentials.GitHubCredentials.of({
      get: (host) =>
        token === null
          ? Effect.fail(new GitHubCredentials.GitHubNotSignedInError({ host }))
          : Effect.succeed({
              host,
              token: Redacted.make(token),
              source: "settings" as const,
              fingerprint: `${host}:test`,
            }),
      saved: () => Effect.succeedNone,
      fingerprint: (host, value) => Effect.succeed(`${host}:${value.length}`),
      invalidate: () => Effect.void,
    }),
  );

describe("gitHttpsAuth.envForRemoteUrl", () => {
  it.effect("injects GH_TOKEN and an https extraheader for github.com", () =>
    Effect.gen(function* () {
      const env = yield* envForRemoteUrl("https://github.com/DrGloo/pickpilot.git");
      assert.equal(env.GH_TOKEN, "settings-token");
      assert.equal(env.GIT_TERMINAL_PROMPT, "0");
      assert.equal(env.GIT_CONFIG_COUNT, "1");
      assert.equal(env.GIT_CONFIG_KEY_0, "http.https://github.com/.extraheader");
      assert.match(env.GIT_CONFIG_VALUE_0 ?? "", /^AUTHORIZATION: basic /);
    }).pipe(Effect.provide(credentials("settings-token"))),
  );

  it.effect("returns empty env for SSH remotes", () =>
    Effect.gen(function* () {
      assert.deepEqual(yield* envForRemoteUrl("git@github.com:DrGloo/pickpilot.git"), {});
    }).pipe(Effect.provide(credentials("settings-token"))),
  );

  it.effect("returns empty env when Tempo has no GitHub credential", () =>
    Effect.gen(function* () {
      assert.deepEqual(yield* envForRemoteUrl("https://github.com/DrGloo/pickpilot.git"), {});
    }).pipe(Effect.provide(credentials(null))),
  );

  it.effect("returns empty env for non-GitHub HTTPS remotes", () =>
    Effect.gen(function* () {
      assert.deepEqual(
        yield* envForRemoteUrl("https://origin.cursor.com/git/rai-code/pickpilot"),
        {},
      );
    }).pipe(Effect.provide(credentials("settings-token"))),
  );
});
