import { expect, it } from "vite-plus/test";

import { compactMenuBranchLabel } from "./ThreadGitControls.logic";

it("keeps emoji whole at both cuts of a long branch name", () => {
  expect(compactMenuBranchLabel("feature/😀-long-branch-name-😀in-menu")).toBe("feature/…in-menu");
});

it.each([
  [
    "ZWJ sequence at the head cut",
    "a".repeat(8) + "\u{1f469}‍\u{1f4bb}" + "z".repeat(20),
    "aaaaaaaa…zzzzzzzz",
  ],
  ["skin tone at the tail cut", "a".repeat(20) + "👍🏽" + "z".repeat(6), "aaaaaaaaa…zzzzzz"],
])("omits a split emoji: %s", (_description, branch, expected) => {
  expect(compactMenuBranchLabel(branch)).toBe(expected);
});

it("keeps flag emoji whole at both cuts of a long branch name", () => {
  expect(compactMenuBranchLabel("feature🇺🇸/12345678901234567890")).toBe("feature…34567890");
  expect(compactMenuBranchLabel("feature/12345678901234567890-🇺🇸123456")).toBe("feature/1…123456");
  expect(compactMenuBranchLabel("feature/12345678901234567890-🇺🇸\u{1D165}1234")).toBe(
    "feature/1…1234",
  );
});

it("keeps combining marks with their letter at both cuts of a long branch name", () => {
  expect(compactMenuBranchLabel("ci/abcdपरीक्षणशाखाबदलावनयापेजसंपादकमनक")).toBe("ci/abcdप…पादकमनक");
  expect(compactMenuBranchLabel("ci/abcdefé-ijklmnopqrstuvwxyz")).toBe("ci/abcdef…stuvwxyz");
  expect(compactMenuBranchLabel("ci/abcdefẩ́rstuvwx")).toBe("ci/abcdef…rstuvwx");
});
