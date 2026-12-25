import {
  parseGitRemoteHost,
  readSourceControlHostSettings,
  recognizeRemoteWith,
} from "@drgloo/source-control-core/shared/definition";
import * as SourceControlHost from "@drgloo/source-control-core/server/SourceControlHost";
import {
  definition as gitHubDefinition,
  settings as gitHubSettings,
} from "@drgloo/source-control-github/shared/definition";
import { requireSettingsSecretLiteral } from "@drgloo/contracts/settingsSecretValue";
import * as HostProcess from "@drgloo/shared/HostProcess";
import * as Base64 from "effect/encoding/Base64";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

/**
 * HTTPS GitHub credentials for a remote URL, when Tempo's source-control host is in context and
 * Settings (or ambient `GH_TOKEN`) has a token. Empty otherwise — including unit tests that never
 * provide `SourceControlHost`.
 */
export const envForRemoteUrl = Effect.fn("GitRemoteAuth.envForRemoteUrl")(function* (
  remoteUrl: string,
) {
  const remote = parseGitRemoteHost(remoteUrl);
  if (remote === null || !/^https:\/\//i.test(remote.remoteUrl)) return {};
  if (recognizeRemoteWith(gitHubDefinition, remote.remoteUrl) === null) return {};

  const environment = yield* HostProcess.Environment;
  const ambient = environment.GH_TOKEN?.trim() || environment.GITHUB_TOKEN?.trim() || null;
  if (ambient) {
    return githubPushEnv(remote.hostname, ambient);
  }

  const host = yield* Effect.serviceOption(SourceControlHost.SourceControlHost);
  if (Option.isNone(host)) return {};

  const withSecrets = yield* host.value.settings
    .getWithSecrets(gitHubDefinition.kind)
    .pipe(Effect.orElseSucceed(() => null));
  if (withSecrets === null) return {};
  const tokenRef = readSourceControlHostSettings(
    gitHubSettings,
    withSecrets.sourceControlHosts[gitHubDefinition.kind],
  ).tokens[remote.hostname];
  const token = yield* requireSettingsSecretLiteral(tokenRef, withSecrets.secretProviders).pipe(
    Effect.map((value) => value.trim() || null),
    Effect.orElseSucceed(() => null),
  );
  if (token === null) return {};
  return githubPushEnv(remote.hostname, token);
});

function githubPushEnv(hostname: string, token: string): NodeJS.ProcessEnv {
  const authorization = `AUTHORIZATION: basic ${Base64.encode(`x-access-token:${token}`)}`;
  return {
    GH_TOKEN: token,
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `http.https://${hostname}/.extraheader`,
    GIT_CONFIG_VALUE_0: authorization,
  };
}
