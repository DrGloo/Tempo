import { describe, expect, it } from "vite-plus/test";
import { exceedsNativeMarkdownBudget, markdownWithLiteralSingleTildes } from "./markdownDocument";

describe("markdownWithLiteralSingleTildes", () => {
  it.each([
    ["about ~5 minutes or ~10", "about \\~5 minutes or \\~10"],
    ["~struck~ and more", "\\~struck\\~ and more"],
    ["a ~~struck~~ b", "a ~~struck~~ b"],
    ["~one~ then ~~two~~", "\\~one\\~ then ~~two~~"],
    ["`~code~` stays", "`~code~` stays"],
    ["see https://example.com/~user/page", "see https://example.com/~user/page"],
    ["[~home~](https://example.com)", "[\\~home\\~](https://example.com)"],
    ["already \\~escaped", "already \\~escaped"],
    ["no tilde", "no tilde"],
  ])("rewrites %j", (source, expected) => {
    expect(markdownWithLiteralSingleTildes(source)).toBe(expected);
  });
});

describe("exceedsNativeMarkdownBudget", () => {
  it("accepts an ordinary reply with a few rules", () => {
    expect(exceedsNativeMarkdownBudget("one\n\n---\n\ntwo\n\n***\n\nthree")).toBe(false);
  });

  it("rejects a reply made of hundreds of rules", () => {
    expect(exceedsNativeMarkdownBudget(Array.from({ length: 300 }, () => "---").join("\n\n"))).toBe(
      true,
    );
    expect(exceedsNativeMarkdownBudget(Array.from({ length: 300 }, () => "- - -").join("\n"))).toBe(
      true,
    );
  });

  it("rejects a reply past the length limit", () => {
    expect(exceedsNativeMarkdownBudget("a".repeat(150_001))).toBe(true);
    expect(exceedsNativeMarkdownBudget("a".repeat(150_000))).toBe(false);
  });
});
