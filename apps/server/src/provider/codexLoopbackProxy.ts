import { codexShellSetVariableNames } from "./codexShellPolicyConfig.ts";

const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "::1"];
const NO_PROXY_SPELLINGS = ["NO_PROXY", "no_proxy"];

export interface CodexLoopbackProxyBypass {
  readonly environment: NodeJS.ProcessEnv;
  readonly configArgs: ReadonlyArray<string>;
}

const hasValue = (value: string | undefined) => (value?.trim() ?? "") !== "";

const isNoProxyName = (name: string) => name.toUpperCase() === "NO_PROXY";

function usesEnvironmentProxy(environment: NodeJS.ProcessEnv): boolean {
  return Object.entries(environment).some(
    ([name, value]) => name.toUpperCase().endsWith("_PROXY") && hasValue(value),
  );
}

function withLoopbackHosts(noProxy: string): string {
  const hosts = noProxy
    .split(",")
    .map((host) => host.trim())
    .filter((host) => host !== "");
  if (hosts.includes("*")) return noProxy;
  return [...new Set([...hosts, ...LOOPBACK_HOSTS])].join(",");
}

function noProxyNamesToExtend(
  environment: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): ReadonlyArray<string> {
  const presentNames = Object.keys(environment).filter(isNoProxyName);
  // Windows reads the registry bypass list only while NO_PROXY is empty.
  if (platform === "win32") return presentNames.filter((name) => hasValue(environment[name]));
  if (presentNames.length > 0) return presentNames;
  // Codex follows the macOS system proxy but not its exceptions list.
  return usesEnvironmentProxy(environment) || platform === "darwin" ? NO_PROXY_SPELLINGS : [];
}

/**
 * Keeps Codex's MCP client off HTTP proxies for loopback, where Tempo's MCP endpoint lives.
 * When the variables are new, agent shells get them blank: a non-empty no_proxy alone makes
 * Python ignore the macOS system proxy. A Codex config that sets them in shells keeps its values.
 */
export function codexLoopbackProxyBypass(input: {
  readonly environment: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
  readonly userConfigToml: string;
}): CodexLoopbackProxyBypass {
  const names = noProxyNamesToExtend(input.environment, input.platform);
  if (names.length === 0) return { environment: input.environment, configArgs: [] };

  const environment = { ...input.environment };
  for (const name of names) environment[name] = withLoopbackHosts(environment[name] ?? "");

  const isNewToShells =
    !Object.keys(input.environment).some(isNoProxyName) && !usesEnvironmentProxy(input.environment);
  const configSetsShellNoProxy = [...codexShellSetVariableNames(input.userConfigToml)].some(
    isNoProxyName,
  );
  const configArgs =
    isNewToShells && !configSetsShellNoProxy
      ? names.flatMap((name) => ["-c", `shell_environment_policy.set.${name}=""`])
      : [];
  return { environment, configArgs };
}
