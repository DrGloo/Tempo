import { describe, expect, it } from "vite-plus/test";

import { truncate, withoutModelUnsafeControls } from "./String.ts";

describe("truncate", () => {
  it("cuts by Unicode code point so emoji stay whole", () => {
    expect(truncate("👍👍👍", 5)).toBe("👍👍👍");
    expect(truncate("👍👍👍👍", 3)).toBe("👍👍👍...");
  });

  it("trims before measuring", () => {
    expect(truncate("  hello  ", 5)).toBe("hello");
  });

  it("drops whitespace at the cut before the ellipsis", () => {
    expect(truncate("hello world", 6)).toBe("hello...");
  });
});

describe("withoutModelUnsafeControls", () => {
  it("drops DEL and C0 controls but keeps tab and newline", () => {
    expect(withoutModelUnsafeControls("a\u007f\u0019b\tc\nd")).toBe("ab\tc\nd");
  });

  it("leaves ordinary text alone", () => {
    expect(withoutModelUnsafeControls('say "hi" \\ ok')).toBe('say "hi" \\ ok');
  });
});
