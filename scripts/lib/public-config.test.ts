// @effect-diagnostics nodeBuiltinImport:off - Tests exercise root env file precedence directly.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { loadRepoEnv } from "./public-config.ts";

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    NodeFS.rmSync(directory, { recursive: true, force: true });
  }
});

describe("loadRepoEnv", () => {
  it("applies process, root local, and root precedence in that order", () => {
    const repoRoot = makeTemporaryDirectory();
    NodeFS.writeFileSync(NodePath.join(repoRoot, ".env"), "PORT=1\nHOST=root\nAPP_VARIANT=root\n");
    NodeFS.writeFileSync(NodePath.join(repoRoot, ".env.local"), "PORT=2\nHOST=local\n");

    expect(loadRepoEnv({ baseEnv: { PORT: "3" }, repoRoot })).toMatchObject({
      PORT: "3",
      HOST: "local",
      APP_VARIANT: "root",
    });
  });

  it("adds no hosted-service identifiers", () => {
    const repoRoot = makeTemporaryDirectory();
    expect(loadRepoEnv({ baseEnv: {}, repoRoot })).toEqual({});
  });
});

function makeTemporaryDirectory() {
  const directory = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tempo-public-config-"));
  temporaryDirectories.push(directory);
  return directory;
}
