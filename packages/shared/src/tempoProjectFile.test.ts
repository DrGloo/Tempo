import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { parseTempoProjectFile, TempoProjectFileFromJson } from "./tempoProjectFile.ts";

const decodeJson = Schema.decodeUnknownSync(TempoProjectFileFromJson);

describe("TempoProjectFileFromJson", () => {
  it("decodes lenient JSONC with comments and trailing commas", () => {
    const decoded = decodeJson(`{
      // team scripts
      "iconPath": "assets/logo.svg",
      "scripts": [
        { "name": "Dev", "command": "pnpm dev", "stopOnSettle": true, },
      ],
    }`);

    expect(decoded.iconPath).toBe("assets/logo.svg");
    expect(decoded.scripts?.[0]).toEqual({ name: "Dev", command: "pnpm dev", stopOnSettle: true });
  });
});

describe("parseTempoProjectFile", () => {
  it("reads project defaults from JSONC with a URL in a block comment", () => {
    expect(
      parseTempoProjectFile(`{
        /* See https://tempo.example/schema/tempo.json */
        "defaultThreadEnvMode": "worktree"
      }`),
    ).toEqual({ defaultThreadEnvMode: "worktree" });
  });
});
