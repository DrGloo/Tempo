import { describe, expect, it } from "vite-plus/test";

import { selectsTextInside } from "./ComposerPendingUserInputPanel.logic";

const inside = { id: "inside" } as unknown as Node;
const outside = { id: "outside" } as unknown as Node;
const option = { contains: (node: Node | null) => node === inside };

describe("selectsTextInside", () => {
  it.each([
    ["no selection", null, false],
    ["a caret", { isCollapsed: true, anchorNode: inside, focusNode: inside }, false],
    [
      "a drag inside the option",
      { isCollapsed: false, anchorNode: inside, focusNode: inside },
      true,
    ],
    [
      "a drag that ends in it",
      { isCollapsed: false, anchorNode: outside, focusNode: inside },
      true,
    ],
    [
      "text selected elsewhere",
      { isCollapsed: false, anchorNode: outside, focusNode: outside },
      false,
    ],
  ])("%s", (_name, selection, expected) => {
    expect(selectsTextInside(selection, option)).toBe(expected);
  });
});
