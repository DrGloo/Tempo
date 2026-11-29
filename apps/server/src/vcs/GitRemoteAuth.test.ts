import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import * as HostProcess from "@drgloo/shared/HostProcess";

import { envForRemoteUrl } from "./GitRemoteAuth.ts";

describe("GitRemoteAuth.envForRemoteUrl", () => {
  it.effect("injects ambient GH_TOKEN for github.com HTTPS remotes", () =>
    Effect.gen(function* () {
      const env = yield* envForRemoteUrl("https://github.com/DrGloo/pickpilot.git");
      assert.equal(env.GH_TOKEN, "ambient-token");
      assert.equal(env.GIT_CONFIG_KEY_0, "http.https://github.com/.extraheader");
    }).pipe(Effect.provideService(HostProcess.Environment, { GH_TOKEN: "ambient-token" })),
  );

  it.effect("returns empty env without SourceControlHost or ambient token", () =>
    Effect.gen(function* () {
      assert.deepEqual(yield* envForRemoteUrl("https://github.com/DrGloo/pickpilot.git"), {});
    }).pipe(Effect.provideService(HostProcess.Environment, {})),
  );

  it.effect("ignores Origin remotes", () =>
    Effect.gen(function* () {
      assert.deepEqual(
        yield* envForRemoteUrl("https://origin.cursor.com/git/rai-code/pickpilot"),
        {},
      );
    }).pipe(Effect.provideService(HostProcess.Environment, { GH_TOKEN: "ambient-token" })),
  );
});
