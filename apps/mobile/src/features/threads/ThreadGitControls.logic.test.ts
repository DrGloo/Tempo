import { expect, it } from "vite-plus/test";

import { compactMenuBranchLabel } from "./ThreadGitControls.logic";

it("keeps emoji whole at both cuts of a long branch name", () => {
  expect(compactMenuBranchLabel("feature/abc😀-long-branch-name-😀-for-menus")).toBe(
    "feature/abc…-for-menus",
  );
});

it("keeps flag emoji whole at both cuts of a long branch name", () => {
  expect(compactMenuBranchLabel("feature/ab🇺🇸-12345678901234567890")).toBe(
    "feature/ab…01234567890",
  );
  expect(compactMenuBranchLabel("feature/12345678901234567890-🇺🇸123456789")).toBe(
    "feature/1234…123456789",
  );
  expect(compactMenuBranchLabel("feature/12345678901234567890-🇺🇸\u{1D165}1234567")).toBe(
    "feature/1234…1234567",
  );
});

it("keeps combining marks with their letter at both cuts of a long branch name", () => {
  expect(compactMenuBranchLabel("tempo/परीक्षणशाखाबदलावनयापेजसंपादकमनक")).toBe("tempo/परीक्षणशा…जसंपादकमनक");
  expect(compactMenuBranchLabel("tempo/abcdefghe\u0301-ijklmnopqrstuvwxyz")).toBe(
    "tempo/abcdefgh…pqrstuvwxyz",
  );
  expect(compactMenuBranchLabel("tempo/abcdefgha\u0302\u0309\u0301pqrstuvwxy")).toBe(
    "tempo/abcdefgh…pqrstuvwxy",
  );
});
