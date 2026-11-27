import * as NodeAssert from "node:assert/strict";

import { describe, it } from "vite-plus/test";

import { codexShellSetVariableNames } from "./codexShellPolicyConfig.ts";

describe("codexShellSetVariableNames", () => {
  it.each([
    {
      name: "reads a set table",
      toml: '[shell_environment_policy.set]\nNO_PROXY = "corp.example"\nPATH_EXTRA = "x"\n',
      expected: ["NO_PROXY", "PATH_EXTRA"],
    },
    {
      name: "reads dotted and quoted keys",
      toml: '[shell_environment_policy]\nset."no_proxy" = "corp"\n',
      expected: ["no_proxy"],
    },
    {
      name: "reads top-level dotted keys",
      toml: 'shell_environment_policy.set.NO_PROXY = "corp"\n',
      expected: ["NO_PROXY"],
    },
    {
      name: "reads inline tables",
      toml: '[shell_environment_policy]\nset = { NO_PROXY = "corp", FOO = "1" }\n',
      expected: ["NO_PROXY", "FOO"],
    },
    {
      name: "reads a profile's set table",
      toml: '[profiles.work.shell_environment_policy.set]\nno_proxy = "corp"\n',
      expected: ["no_proxy"],
    },
    {
      name: "ignores comments, exclude lists, other tables and strings",
      toml: [
        "# NO_PROXY is set by the VPN script",
        "[shell_environment_policy]",
        'exclude = ["NO_PROXY", "no_proxy"] # keep no_proxy out',
        "[shell_environment_policy.set] # shell overrides",
        'NOTE = "NO_PROXY = x # not a key"',
        "[mcp_servers.local.env]",
        'NO_PROXY = "corp"',
      ].join("\n"),
      expected: ["NOTE"],
    },
  ])("$name", ({ toml, expected }) => {
    NodeAssert.deepStrictEqual([...codexShellSetVariableNames(toml)], expected);
  });
});
