import { describe, expect, it } from "vite-plus/test";

import {
  classifyThemeBackgroundBytes,
  isAnimatedImageBytes,
  isVideoBytes,
} from "./themeBackgroundStill";

function png(
  chunks: ReadonlyArray<{ readonly type: string; readonly data: Uint8Array }>,
): Uint8Array {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const parts: number[] = [...signature];
  for (const chunk of chunks) {
    const length = chunk.data.length;
    parts.push(
      (length >>> 24) & 0xff,
      (length >>> 16) & 0xff,
      (length >>> 8) & 0xff,
      length & 0xff,
    );
    for (let i = 0; i < 4; i += 1) parts.push(chunk.type.charCodeAt(i)!);
    parts.push(...chunk.data);
    parts.push(0, 0, 0, 0);
  }
  return Uint8Array.from(parts);
}

function chunk(
  type: string,
  data: Uint8Array = new Uint8Array(),
): { type: string; data: Uint8Array } {
  return { type, data };
}

function riffWebp(
  chunks: ReadonlyArray<{ readonly type: string; readonly data: Uint8Array }>,
): Uint8Array {
  const body: number[] = [];
  for (const part of chunks) {
    for (let i = 0; i < 4; i += 1) body.push(part.type.charCodeAt(i)!);
    const size = part.data.length;
    body.push(size & 0xff, (size >>> 8) & 0xff, (size >>> 16) & 0xff, (size >>> 24) & 0xff);
    body.push(...part.data);
    if (size & 1) body.push(0);
  }
  const bytes = new Uint8Array(12 + body.length);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  const fileSize = 4 + body.length;
  bytes[4] = fileSize & 0xff;
  bytes[5] = (fileSize >>> 8) & 0xff;
  bytes[6] = (fileSize >>> 16) & 0xff;
  bytes[7] = (fileSize >>> 24) & 0xff;
  bytes.set([0x57, 0x45, 0x42, 0x50], 8);
  bytes.set(body, 12);
  return bytes;
}

describe("isAnimatedImageBytes", () => {
  it("treats every GIF as animated", () => {
    expect(isAnimatedImageBytes(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBe(true);
    expect(isAnimatedImageBytes(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]))).toBe(true);
  });

  it("detects APNG via an acTL chunk before IDAT", () => {
    expect(
      isAnimatedImageBytes(
        png([chunk("IHDR", new Uint8Array(13)), chunk("acTL", new Uint8Array(8)), chunk("IDAT")]),
      ),
    ).toBe(true);
    expect(isAnimatedImageBytes(png([chunk("IHDR", new Uint8Array(13)), chunk("IDAT")]))).toBe(
      false,
    );
  });

  it("finds acTL after a large ancillary chunk", () => {
    const large = new Uint8Array(64 * 1024);
    expect(
      isAnimatedImageBytes(
        png([
          chunk("IHDR", new Uint8Array(13)),
          chunk("iCCP", large),
          chunk("acTL", new Uint8Array(8)),
          chunk("IDAT"),
        ]),
      ),
    ).toBe(true);
  });

  it("reads the WebP VP8X animation bit", () => {
    expect(
      isAnimatedImageBytes(
        riffWebp([
          { type: "VP8X", data: Uint8Array.from([0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0]) },
          { type: "ANIM", data: new Uint8Array(6) },
        ]),
      ),
    ).toBe(true);
    expect(
      isAnimatedImageBytes(
        riffWebp([{ type: "VP8X", data: Uint8Array.from([0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0]) }]),
      ),
    ).toBe(false);
    expect(
      isAnimatedImageBytes(riffWebp([{ type: "VP8L", data: Uint8Array.from([0, 0, 0, 0]) }])),
    ).toBe(false);
  });

  it("ignores unrelated bytes", () => {
    expect(isAnimatedImageBytes(Uint8Array.from([0xff, 0xd8, 0xff]))).toBe(false);
    expect(isAnimatedImageBytes(new Uint8Array())).toBe(false);
  });
});

describe("video background bytes", () => {
  it("detects MP4 via an ftyp box at offset 4", () => {
    const bytes = new Uint8Array(12);
    bytes.set([0x66, 0x74, 0x79, 0x70], 4);
    expect(isVideoBytes(bytes)).toBe(true);
    expect(classifyThemeBackgroundBytes(bytes)).toBe("video");
  });

  it("detects WebM via the EBML magic", () => {
    const bytes = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x00]);
    expect(isVideoBytes(bytes)).toBe(true);
    expect(classifyThemeBackgroundBytes(bytes)).toBe("video");
  });

  it("does not treat images as video", () => {
    expect(isVideoBytes(Uint8Array.from([0xff, 0xd8, 0xff]))).toBe(false);
    expect(classifyThemeBackgroundBytes(Uint8Array.from([0xff, 0xd8, 0xff]))).toBe("static");
  });
});
