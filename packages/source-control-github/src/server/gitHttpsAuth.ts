import {
  parseGitRemoteHost,
  recognizeRemoteWith,
} from "@drgloo/source-control-core/shared/definition";
import * as Base64 from "effect/encoding/Base64";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import { definition } from "../shared/definition.ts";
import * as GitHubCredentials from "./GitHubCredentials.ts";

/**
 * Env that authenticates HTTPS Git traffic to a GitHub host Tempo already has a credential for.
 * Sets `GH_TOKEN` for `gh auth git-credential`, and an `http.<host>.extraheader` so push still
 * works when that helper is absent. Empty when the remote is not GitHub HTTPS or Tempo has no
 * credential.
 */
export const envForRemoteUrl = Effect.fn("GitHubGitHttpsAuth.envForRemoteUrl")(function* (
  remoteUrl: string,
) {
  const remote = parseGitRemoteHost(remoteUrl);
  if (remote === null) return {};
  // Local paths and scp-like SSH remotes never start with https://.
  if (!/^https:\/\//i.test(remote.remoteUrl)) return {};
  if (recognizeRemoteWith(definition, remote.remoteUrl) === null) return {};

  const credentials = yield* GitHubCredentials.GitHubCredentials;
  const credential = yield* credentials.get(remote.hostname).pipe(Effect.orElseSucceed(() => null));
  if (credential === null) return {};

  const token = Redacted.value(credential.token);
  const authorization = `AUTHORIZATION: basic ${Base64.encode(`x-access-token:${token}`)}`;
  // Fresh keys: the server's Git spawn appends its own `GIT_CONFIG_*` after these.
  return {
    GH_TOKEN: token,
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `http.https://${remote.hostname}/.extraheader`,
    GIT_CONFIG_VALUE_0: authorization,
  } satisfies NodeJS.ProcessEnv;
});
