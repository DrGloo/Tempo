import { describe, expect, it } from "vite-plus/test";

import type { BrowserRow } from "../codeThreads.ts";
import { browserKey, renderBrowser, selectedIndex } from "./browser.ts";
import { TUI_THEMES } from "./themes.ts";

const rows = [
  { kind: "project", key: "p:p", projectId: "p", title: "P", count: 500 },
  ...Array.from({ length: 500 }, (_, index) => ({
    kind: "thread",
    key: `t:${index}`,
    projectId: "p",
    status: "idle",
    thread: {
      id: `${index}`,
      title: `thread ${index}\x1b[2J`,
      modelSelection: { instanceId: "codex", model: "m" },
    },
  })),
] as unknown as ReadonlyArray<BrowserRow>;

describe("thread browser", () => {
  it("starts on the first thread and follows the chosen key", () => {
    expect(selectedIndex(rows, { query: "", selected: undefined })).toBe(1);
    expect(selectedIndex(rows, { query: "", selected: "t:40" })).toBe(41);
  });

  it("opens threads and creates from project headers or Ctrl+N", () => {
    const enter = { kind: "key", name: "return" } as const;
    expect(browserKey(rows, { query: "", selected: "t:3" }, enter, 10)).toEqual({
      kind: "open",
      threadId: "3",
    });
    expect(browserKey(rows, { query: "", selected: "p:p" }, enter, 10)).toEqual({
      kind: "create",
      projectId: "p",
    });
    expect(
      browserKey(rows, { query: "", selected: "t:3" }, { kind: "key", name: "escape" }, 10),
    ).toEqual({ kind: "close" });
  });

  it("renders only a window around the selection, with titles sanitized", () => {
    const frame = renderBrowser({
      rows: 12,
      cols: 80,
      theme: TUI_THEMES.opencode,
      items: rows,
      state: { query: "", selected: "t:300" },
      activeThreadId: "300",
      loading: false,
      error: undefined,
      notice: undefined,
    });
    expect(frame.lines).toHaveLength(12);
    const text = frame.lines.join("\n");
    expect(text).toContain("thread 300");
    expect(text).not.toContain("thread 400");
    expect(text).not.toContain("\x1b[2J");
  });
});
