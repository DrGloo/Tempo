import * as NodeAssert from "node:assert/strict";

import { describe, it } from "vite-plus/test";

import { codexLoopbackProxyBypass } from "./codexLoopbackProxy.ts";

const LOOPBACK = "127.0.0.1,localhost,::1";
const BLANK_SHELL_NO_PROXY = [
  "-c",
  'shell_environment_policy.set.NO_PROXY=""',
  "-c",
  'shell_environment_policy.set.no_proxy=""',
];

describe("codexLoopbackProxyBypass", () => {
  it.each([
    {
      name: "exempts loopback from the macOS system proxy and keeps shells unchanged",
      platform: "darwin" as const,
      environment: {},
      expectedEnvironment: { NO_PROXY: LOOPBACK, no_proxy: LOOPBACK },
      expectedConfigArgs: BLANK_SHELL_NO_PROXY,
    },
    {
      name: "leaves shell values to a Codex config that sets them",
      platform: "darwin" as const,
      environment: {},
      userConfigToml: '[shell_environment_policy.set]\nNO_PROXY = "corp.example"\n',
      expectedEnvironment: { NO_PROXY: LOOPBACK, no_proxy: LOOPBACK },
      expectedConfigArgs: [],
    },
    {
      name: "still blanks shells when the config only mentions no_proxy outside the set table",
      platform: "darwin" as const,
      environment: {},
      userConfigToml:
        '# no_proxy comes from the VPN\n[shell_environment_policy]\nexclude = ["no_proxy"]\n',
      expectedEnvironment: { NO_PROXY: LOOPBACK, no_proxy: LOOPBACK },
      expectedConfigArgs: BLANK_SHELL_NO_PROXY,
    },
    {
      name: "creates both spellings next to an environment proxy",
      platform: "linux" as const,
      environment: { HTTPS_PROXY: "http://proxy:8080" },
      expectedEnvironment: {
        HTTPS_PROXY: "http://proxy:8080",
        NO_PROXY: LOOPBACK,
        no_proxy: LOOPBACK,
      },
      expectedConfigArgs: [],
    },
    {
      name: "extends each existing spelling with its own hosts",
      platform: "darwin" as const,
      environment: { NO_PROXY: "corp.example, localhost", no_proxy: "" },
      expectedEnvironment: {
        NO_PROXY: "corp.example,localhost,127.0.0.1,::1",
        no_proxy: LOOPBACK,
      },
      expectedConfigArgs: [],
    },
    {
      name: "keeps a wildcard as written",
      platform: "linux" as const,
      environment: { NO_PROXY: "*" },
      expectedEnvironment: { NO_PROXY: "*" },
      expectedConfigArgs: [],
    },
    {
      name: "changes nothing on Linux without proxy variables",
      platform: "linux" as const,
      environment: { PATH: "/bin" },
      expectedEnvironment: { PATH: "/bin" },
      expectedConfigArgs: [],
    },
    {
      name: "keeps the Windows registry bypass list by leaving an empty NO_PROXY alone",
      platform: "win32" as const,
      environment: { HTTPS_PROXY: "http://proxy:8080", NO_PROXY: "" },
      expectedEnvironment: { HTTPS_PROXY: "http://proxy:8080", NO_PROXY: "" },
      expectedConfigArgs: [],
    },
    {
      name: "extends a Windows NO_PROXY that is already set",
      platform: "win32" as const,
      environment: { NO_PROXY: "corp.example" },
      expectedEnvironment: { NO_PROXY: `corp.example,${LOOPBACK}` },
      expectedConfigArgs: [],
    },
  ])("$name", (row) => {
    const bypass = codexLoopbackProxyBypass({
      environment: row.environment,
      platform: row.platform,
      userConfigToml: row.userConfigToml ?? "",
    });

    NodeAssert.deepStrictEqual(bypass.environment, row.expectedEnvironment);
    NodeAssert.deepStrictEqual(bypass.configArgs, row.expectedConfigArgs);
  });
});
