import { describe, expect, it } from "vite-plus/test";

import { fullscreenTakesScreen } from "./htmlFullscreen.ts";

describe("fullscreenTakesScreen", () => {
  it.each([
    [null, false],
    ["WEBVIEW", false],
    ["IFRAME", false],
    ["VIDEO", true],
    ["DIV", true],
  ] as const)("%s -> %s", (tagName, expected) => {
    expect(fullscreenTakesScreen(tagName === null ? null : { tagName })).toBe(expected);
  });
});
