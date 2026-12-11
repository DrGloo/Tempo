import { readAloudText } from "@drgloo/shared/read-aloud";
import { expect, it } from "vite-plus/test";

import { prepareReadAloudMath } from "./readAloudMath";

it("reads formulas as their TeX source", () => {
  const markdown =
    "The loss is $x^2 + y^2$ over $n$ samples.\n\n$$\n\\frac{a}{b}\n$$\n\nPrices stay $5 and $10.";
  expect(prepareReadAloudMath(markdown)).toBeUndefined();
  expect(readAloudText(markdown, true)).toContain("$x^2 + y^2$");
});
