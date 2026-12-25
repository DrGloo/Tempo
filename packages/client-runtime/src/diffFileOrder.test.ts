import { describe, expect, it } from "vite-plus/test";

import { orderDiffFilesForReview } from "./diffFileOrder.ts";

const order = (paths: ReadonlyArray<string>) => orderDiffFilesForReview(paths, (path) => path);

describe("orderDiffFilesForReview", () => {
  it("places source before tests and generated files across path conventions", () => {
    const source = ["src/app.ts", "src/dist.ts", "src/testing.ts"];
    const tests = [
      "src/__tests__/app.ts",
      "src/app_test.go",
      "src/app.spec.tsx",
      "src/app.test.ts",
      "src/test_app.py",
      "test/app.ts",
      "tests/helpers/app.ts",
    ];
    const generated = [
      "apps/web/package-lock.json",
      "dist/app.js",
      "packages/core/vendor/lib.js",
      "pnpm-lock.yaml",
      "public/app.min.js",
      "src/__snapshots__/app.ts",
      "src/api.generated.ts",
      "src/app.test.ts.snap",
    ];
    expect(order([...generated, ...tests, ...source].toReversed())).toEqual([
      ...source,
      ...tests.slice(0, 5),
      // Generated files under src/ stay in src/ so the list matches the tree.
      "src/__snapshots__/app.ts",
      "src/api.generated.ts",
      "src/app.test.ts.snap",
      ...tests.slice(5),
      ...generated.slice(0, 5),
    ]);
  });

  it("pulls a test listed last into its directory", () => {
    expect(
      order([
        "server/device/Host.ts",
        "web/settings.ts",
        "server/ws.ts",
        "server/device/Host.test.ts",
        "web/settings.test.ts",
      ]),
    ).toEqual([
      "server/device/Host.ts",
      "server/device/Host.test.ts",
      "server/ws.ts",
      "web/settings.ts",
      "web/settings.test.ts",
    ]);
  });

  it("pairs a test with the source whose name carries its own dotted suffix", () => {
    expect(
      order([
        "src/c.browser.test.tsx",
        "src/b.test.ts",
        "src/a.logic.test.ts",
        "src/c.tsx",
        "src/b.ts",
        "src/a.logic.ts",
      ]),
    ).toEqual([
      "src/a.logic.ts",
      "src/b.ts",
      "src/c.tsx",
      "src/a.logic.test.ts",
      "src/b.test.ts",
      "src/c.browser.test.tsx",
    ]);
  });

  it("puts a test with no source in the diff after the ones that have theirs", () => {
    expect(order(["src/orphan.spec.ts", "src/a.test.ts", "src/a.ts"])).toEqual([
      "src/a.ts",
      "src/a.test.ts",
      "src/orphan.spec.ts",
    ]);
  });
});
