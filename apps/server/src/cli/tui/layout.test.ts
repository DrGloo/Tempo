import { describe, expect, it } from "vite-plus/test";

import { parseTerminalInput } from "./inputParser.ts";
import { filterModalItems, renderTuiFrame, type TuiRenderState } from "./layout.ts";
import { stripAnsi, visibleLength } from "./screen.ts";
import { TUI_THEMES } from "./themes.ts";

function makeState(overrides?: Partial<TuiRenderState>): TuiRenderState {
  return {
    rows: 30,
    cols: 120,
    theme: TUI_THEMES.opencode,
    projectTitle: "Tempo",
    workspaceRoot: "/Users/rai/Documents/GitHub/Tempo",
    branch: "feat/tempo-code-cli",
    serverOrigin: "http://127.0.0.1:57416",
    autoStarted: true,
    threadId: "a3c9652b-1111-2222-3333-444444444444",
    threadTitle: "Tempo (CLI)",
    provider: "claudeAgent",
    model: "claude-opus-5-5",
    runtimeMode: "auto-accept-edits",
    providerCount: 10,
    readyProviderCount: 3,
    sidebarOpen: true,
    entries: [],
    scrollOffset: 0,
    running: false,
    spinnerFrame: "⠋",
    statusLabel: "Ready",
    inputText: "",
    inputCursor: 0,
    slashSuggestions: [],
    agents: [
      {
        index: 0,
        threadId: "a3c9652b-1111-2222-3333-444444444444",
        provider: "claudeAgent",
        model: "claude-opus-5-5",
        status: "idle",
        title: "Tempo (CLI)",
        active: true,
      },
    ],
    modifiedFiles: [{ code: " M", path: "apps/server/src/cli/code.ts" }],
    modal: undefined,
    toast: undefined,
    ...overrides,
  };
}

describe("OpenCode TUI layout", () => {
  it("renders exact rows × cols frame with Home screen and right sidebar", () => {
    const state = makeState();
    const { frame } = renderTuiFrame(state);
    expect(frame.lines.length).toBe(state.rows);
    for (const line of frame.lines) {
      expect(visibleLength(line)).toBeLessThanOrEqual(state.cols);
    }
    const plain = frame.lines.map(stripAnsi).join("\n");
    expect(plain).toContain("tempo");
    expect(plain).toContain("SESSION");
    expect(plain).toContain("AGENTS (1)");
    expect(plain).toContain("CHANGES (1)");
    expect(plain).toContain("Ctrl+P");
  });

  it("auto-hides sidebar on narrow terminals without overflowing columns", () => {
    const state = makeState({ cols: 72, rows: 24 });
    const { frame } = renderTuiFrame(state);
    expect(frame.lines.length).toBe(24);
    for (const line of frame.lines) {
      expect(visibleLength(line)).toBeLessThanOrEqual(72);
    }
    const plain = frame.lines.map(stripAnsi).join("\n");
    expect(plain).not.toContain("SHORTCUTS");
  });

  it("renders markdown transcript, tool cards, and floating command palette modal", () => {
    const state = makeState({
      entries: [
        { id: "u1", kind: "user", text: "Check the CLI tests" },
        { id: "t1", kind: "activity", text: "$ vp test run ✓", status: "completed" },
        {
          id: "a1",
          kind: "assistant",
          header: "claudeAgent/claude-opus-5-5",
          text: "## Summary\n\n- All **27 tests** pass\n```ts\nconst ok = true;\n```",
          footer: "✓ 2.1s · 1 tools",
        },
      ],
      modal: {
        kind: "list",
        modalId: "palette",
        title: "Command Palette",
        items: [
          { id: "models", label: "Switch Provider / Model", badge: "Ctrl+O", value: "models" },
          { id: "theme", label: "Switch Theme", value: "theme" },
        ],
        query: "mod",
        cursor: 0,
      },
    });
    const { frame } = renderTuiFrame(state);
    expect(frame.lines.length).toBe(state.rows);
    expect(frame.showCursor).toBe(false);
    const plain = frame.lines.map(stripAnsi).join("\n");
    expect(plain).toContain("Command Palette");
    expect(plain).toContain("Switch Provider / Model");
    expect(plain).not.toContain("Switch Theme");
  });

  it("filters modal items case-insensitively", () => {
    const items = [
      { id: "1", label: "Claude", detail: "(claudeAgent)", value: 1 },
      { id: "2", label: "Grok Build", detail: "(cursor)", value: 2 },
    ];
    expect(filterModalItems(items, "cur").map((i) => i.id)).toEqual(["2"]);
  });

  it("parses SGR mouse wheel sequences atomically without leaking digits into text", () => {
    const events = parseTerminalInput("\x1b[<64;44;35M\x1b[<65;44;35Mhi\x1b[A\x10\r");
    expect(events).toEqual([
      { kind: "mouse", button: 64, x: 44, y: 35, release: false },
      { kind: "mouse", button: 65, x: 44, y: 35, release: false },
      { kind: "key", name: "char", str: "h" },
      { kind: "key", name: "char", str: "i" },
      { kind: "key", name: "up" },
      { kind: "key", name: "char", str: "p", ctrl: true },
      { kind: "key", name: "return" },
    ]);
  });

  it("parses bracketed paste, Option word shortcuts, and F2 cleanly", () => {
    const events = parseTerminalInput("\x1b[200~line1\r\nline2\x1b[201~\x1b\x7f\x1bb\x1bf\x1bOQ");
    expect(events).toEqual([
      { kind: "paste", text: "line1\nline2" },
      { kind: "key", name: "backspace", alt: true },
      { kind: "key", name: "left", alt: true },
      { kind: "key", name: "right", alt: true },
      { kind: "key", name: "f2" },
    ]);
  });
});
