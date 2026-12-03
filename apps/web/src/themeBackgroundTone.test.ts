import { describe, expect, it } from "vite-plus/test";

import { backgroundToneFilter } from "./themeBackgroundTone";

const at = (hour: number, minute = 0) => new Date(2026, 5, 1, hour, minute);

describe("backgroundToneFilter", () => {
  it("leaves the wallpaper untouched in the early afternoon", () => {
    expect(backgroundToneFilter(at(14))).toBe("brightness(1.000) sepia(0.000)");
  });

  it("is dimmest in the small hours without a warm cast", () => {
    expect(backgroundToneFilter(at(2))).toBe("brightness(0.600) sepia(0.000)");
  });

  it("warms the image most at dawn and dusk", () => {
    expect(backgroundToneFilter(at(8))).toBe("brightness(0.800) sepia(0.300)");
    expect(backgroundToneFilter(at(20))).toBe("brightness(0.800) sepia(0.300)");
  });

  it("changes gradually between those points", () => {
    const brightness = (hour: number) =>
      Number(/brightness\(([\d.]+)\)/.exec(backgroundToneFilter(at(hour)))?.[1]);
    expect(brightness(10)).toBeGreaterThan(brightness(8));
    expect(brightness(10)).toBeLessThan(brightness(14));
    expect(brightness(23)).toBeLessThan(brightness(20));
  });
});
