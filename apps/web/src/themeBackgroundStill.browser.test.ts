import { describe, expect, it } from "vite-plus/test";

import { isAnimatedImage, makeStillFrame } from "./themeBackgroundStill";

/** A 1×1 two-frame GIF so the browser has a real animated decode target. */
function animatedGif(): Blob {
  return new Blob(
    [
      Uint8Array.from([
        0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x01, 0x00, 0xff, 0xff,
        0xff, 0x00, 0x00, 0x00, 0x21, 0xf9, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00,
        0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x21, 0xf9, 0x04,
        0x00, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
        0x02, 0x02, 0x44, 0x01, 0x00, 0x3b,
      ]),
    ],
    { type: "image/gif" },
  );
}

describe("makeStillFrame", () => {
  it("returns a still image for an animated GIF", async () => {
    const gif = animatedGif();
    expect(await isAnimatedImage(gif)).toBe(true);
    const still = await makeStillFrame(gif);
    expect(still).not.toBeNull();
    expect(still!.type).toMatch(/^image\//);
    expect(still!.size).toBeGreaterThan(0);
    expect(await isAnimatedImage(still!)).toBe(false);
  });

  it("returns null when decoding fails", async () => {
    expect(await makeStillFrame(new Blob(["not-an-image"], { type: "image/gif" }))).toBeNull();
  });
});
