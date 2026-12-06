import { describe, expect, it } from "vite-plus/test";

import {
  clipAnsi,
  displayWidth,
  sanitizeTerminalText,
  scrollToCursor,
  stripAnsi,
  visibleLength,
  wrapPlainText,
} from "./screen.ts";
import { styleText, TUI_THEMES } from "./themes.ts";

describe("sanitizeTerminalText", () => {
  it("removes escape sequences and controls but keeps newlines", () => {
    expect(
      sanitizeTerminalText(
        "\x1b]0;title\x07a\x1b[2Jb\x1b]8;;http://x\x1b\\c\x9b31md\x00\x08\r\ne\rf‮g\x1b",
      ),
    ).toBe("abcd\ne\nfg");
    expect(sanitizeTerminalText("a\tb")).toBe("a   b");
  });
});

describe("display width", () => {
  it("measures CJK and emoji graphemes", () => {
    expect(displayWidth("漢字")).toBe(4);
    expect(displayWidth("👩‍👩‍👧")).toBe(2);
    expect(displayWidth("é")).toBe(1);
  });

  it("clips and wraps without splitting graphemes", () => {
    expect(stripAnsi(clipAnsi("😀😀😀", 4))).toBe("😀…");
    expect(wrapPlainText("漢字漢字漢字", 8)).toEqual(["漢字漢字", "漢字"]);
    for (const line of wrapPlainText("hello 世界世界世界 world", 8)) {
      expect(visibleLength(line)).toBeLessThanOrEqual(8);
    }
  });

  it("scrolls so the cursor stays visible", () => {
    expect(scrollToCursor("漢字漢字漢字", 6, 5)).toEqual({ text: "漢字", column: 4 });
    expect(scrollToCursor("abcdef", 0, 4)).toEqual({ text: "abcd", column: 0 });
  });
});

describe("styleText", () => {
  it("restores the outer color after an inner reset", () => {
    const { primary, text } = TUI_THEMES.opencode;
    const inner = styleText("b", { fg: primary });
    const outer = styleText(`a${inner}c`, { fg: text });
    expect(outer).toContain(`\x1b[0m\x1b[38;2;${text.r};${text.g};${text.b}mc`);
  });
});
